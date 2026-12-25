type MiniCinemaEnv = { GEMINI_API_KEY?: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-minicinema-function": "active"
    }
  });

const languages: Record<string, string> = {
  tr: "Turkish",
  de: "German",
  en: "English",
  nl: "Dutch",
  "nl-BE": "Flemish (Belgian Dutch)",
  fr: "French",
  it: "Italian"
};

// Diagnostic endpoint: opening /api/minicinema/story in a browser confirms
// that the Pages Function is deployed without exposing the API key.
export const onRequestGet = async ({ request, env }: { request: Request; env: MiniCinemaEnv }) => {
  const url = new URL(request.url);
  if (url.searchParams.get("probe") === "2") {
    if (!env.GEMINI_API_KEY) return json({ ok: false, stage: "configuration", configured: false }, 503);
    try {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Write a very short Turkish story in JSON only: {"title":"...","story":"..."}. Idea: A lost puppy on a cold winter night.' }] }],
          generationConfig: { responseMimeType: "application/json", maxOutputTokens: 700 }
        })
      });
      const raw = await response.text();
      let data: any = {};
      try { data = JSON.parse(raw); } catch {}
      const output = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("").trim();
      return json({
        ok: response.ok,
        stage: "short-story-test",
        httpStatus: response.status,
        responseReceived: Boolean(output),
        finishReason: data?.candidates?.[0]?.finishReason,
        output: output?.slice(0, 400),
        error: data?.error?.message || (response.ok ? undefined : raw.slice(0, 250))
      }, response.ok ? 200 : 502);
    } catch (error) {
      return json({ ok: false, stage: "short-story-fetch", error: error instanceof Error ? error.message : String(error) }, 502);
    }
  }
  if (url.searchParams.get("probe") !== "1") {
    return json({ ok: true, service: "MiniCinema story API", configured: Boolean(env.GEMINI_API_KEY) });
  }
  if (!env.GEMINI_API_KEY) return json({ ok: false, stage: "configuration", configured: false }, 503);
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with OK only." }] }], generationConfig: { maxOutputTokens: 10 } })
    });
    const raw = await response.text();
    let data: any = {};
    try { data = JSON.parse(raw); } catch {}
    return json({
      ok: response.ok,
      stage: "gemini",
      httpStatus: response.status,
      responseReceived: Boolean(data?.candidates?.length),
      error: data?.error?.message || (response.ok ? undefined : raw.slice(0, 250))
    }, response.ok ? 200 : 502);
  } catch (error) {
    return json({ ok: false, stage: "fetch", error: error instanceof Error ? error.message : String(error) }, 502);
  }
};

export const onRequestPost = async ({
  request,
  env
}: {
  request: Request;
  env: MiniCinemaEnv
}) => {
  try {
    if (!env.GEMINI_API_KEY) {
      return json({ error: "GEMINI_API_KEY Cloudflare Pages secret olarak bulunamadı." }, 503);
    }

    let body: { idea?: string; language?: string; subtitleLanguage?: string };
    try {
      body = await request.json() as { idea?: string; language?: string; subtitleLanguage?: string };
    } catch {
      return json({ error: "İstek JSON formatında değil." }, 400);
    }

    const idea = String(body.idea || "").trim();
    const language = String(body.language || "tr");
    const subtitleLanguage = String(body.subtitleLanguage || "none");
    const wordCount = idea.split(/\s+/).filter(Boolean).length;

    if (wordCount < 3) return json({ error: "Lütfen en az 3 kelime yaz." }, 400);
    if (idea.length > 700) return json({ error: "Fikir en fazla 700 karakter olabilir." }, 400);

    const targetLanguage = languages[language] || "Turkish";
    const targetSubtitleLanguage = subtitleLanguage === "none" ? "no subtitles" : (languages[subtitleLanguage] || "Turkish");
    const prompt = [
      "You are a short-film screenwriter. Write the original story and voiceover in " + targetLanguage + ".",
      "Create a coherent family-friendly short story from the user's idea, with a beginning, middle, climax and satisfying ending.",
      "Return exactly 6 concise scenes. Each scene must have one short visual description, one short voiceover sentence in " + targetLanguage + ", and one subtitle sentence in " + targetSubtitleLanguage + ".",
      "Keep the title short, the story under 90 words, and each visual/narration/subtitle field under 16 words.",
      "Translate the same story faithfully for subtitles. Do not create a second story or change plot details.",
      "If subtitle language is no subtitles, set subtitleStory and every scene subtitle to an empty string.",
      "Return valid JSON only, without markdown, using this schema:",
      '{"title":"...","story":"...","subtitleStory":"...","scenes":[{"visual":"...","narration":"...","subtitle":"..."},{"visual":"...","narration":"...","subtitle":"..."},{"visual":"...","narration":"...","subtitle":"..."},{"visual":"...","narration":"...","subtitle":"..."},{"visual":"...","narration":"...","subtitle":"..."},{"visual":"...","narration":"...","subtitle":"..."}]}',
      "User idea: " + idea
    ].join("\n");

    const requestBody = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 1600
      }
    });
    let upstream: Response | undefined;
    let activeModel = "gemini-3.8-flash";
    const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
    // Try the primary model, then the lighter high-throughput model if busy or rate-limited.
    for (const model of models) {
      activeModel = model;
      upstream = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY
          },
          body: requestBody
        }
      );
      if (upstream.status !== 429 && upstream.status !== 503) break;
      if (model !== models[models.length - 1]) {
        await new Promise(resolve => setTimeout(resolve, 1800));
      }
    }

    const upstreamText = await upstream!.text();
    let upstreamData: any;
    try {
      upstreamData = JSON.parse(upstreamText);
    } catch {
      return json({ error: "Google Gemini beklenmeyen yanıt döndürdü.", detail: upstreamText.slice(0, 300) }, 502);
    }

    if (!upstream.ok) {
      const status = upstream.status === 429 ? 429 : upstream.status === 503 ? 503 : 502;
      const message = upstream.status === 429
        ? "Gemini ücretsiz kullanım kotası veya istek sıklığı sınırına ulaşıldı. 30-60 saniye bekleyip tekrar deneyin."
        : upstreamData?.error?.message || ("Gemini API HTTP " + upstream.status);
      return json({ error: message, upstreamStatus: upstream.status, model: activeModel }, status);
    }

    const generated = upstreamData?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string }) => part.text || "")
      .join("")
      .trim();

    if (!generated) {
      return json({
        error: "Gemini boş yanıt verdi.",
        finishReason: upstreamData?.candidates?.[0]?.finishReason || "unknown"
      }, 502);
    }

    let result: any;
    try {
      result = JSON.parse(generated);
    } catch {
      return json({ error: "Gemini yanıtı JSON olarak çözümlenemedi.", detail: generated.slice(0, 300) }, 502);
    }

    if (!result.title || !result.story || !Array.isArray(result.scenes) || result.scenes.length !== 6) {
      return json({ error: "Gemini hikâyeyi beklenen 6 sahne formatında üretmedi." }, 502);
    }

    return json({
      model: activeModel,
      title: String(result.title),
      story: String(result.story),
      subtitleStory: String(result.subtitleStory || ""),
      subtitleLanguage,
      scenes: result.scenes.map((scene: any) => ({
        visual: String(scene.visual || ""),
        narration: String(scene.narration || ""),
        subtitle: String(scene.subtitle || "")
      }))
    });
  } catch (error) {
    return json({
      error: "MiniCinema sunucu fonksiyonunda beklenmeyen hata.",
      detail: error instanceof Error ? error.message : String(error)
    }, 500);
  }
};
