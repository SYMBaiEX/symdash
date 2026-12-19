"use strict";

const endpoint = "https://api.fireworks.ai/inference/v1/chat/completions";

const fireworksModels = [
  { id: "accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast", name: "DeepSeek V4.1 Flash 1214 Ultra-fast" },
  { id: "accounts/fireworks/models/deepseek-v4p1-flash-1214", name: "DeepSeek V4.1 Flash 1214 Standard" },
];

function fireworksRequest(model, { instructions, prompt, frame, schema, speechOnly }) {
  const content = [{ type: "text", text: prompt }];
  if (frame) {
    if (typeof frame.jpeg !== "string" || !frame.jpeg || frame.jpeg.length > 9_000_000) {
      throw new Error("Fireworks needs a valid window image under 10 MB.");
    }
    content.push({
      type: "image_url", image_url: { url: "data:image/jpeg;base64," + frame.jpeg },
    });
  }
  return {
    model,
    messages: [{ role: "system", content: instructions }, { role: "user", content }],
    reasoning_effort: "none",
    max_tokens: 2048,
    stream: true,
    ...(speechOnly ? {} : {
      response_format: { type: "json_schema", json_schema: { name: "call_step", schema } },
    }),
  };
}

async function readFireworksStream(response, input, signal) {
  if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
    throw new Error("Fireworks returned an unexpected response format.");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let data = [];
  let answer = "";
  let bytes = 0;
  let finished = false;
  let done = false;

  function dispatch() {
    if (!data.length) return;
    const event = data.join("\n");
    data = [];
    if (event === "[DONE]") {
      done = true;
      return;
    }
    let chunk;
    try { chunk = JSON.parse(event); }
    catch { throw new Error("Fireworks returned an unreadable stream."); }
    if (chunk?.error || !Array.isArray(chunk?.choices) || chunk.choices.length > 1) {
      throw new Error("Fireworks returned an unsupported reply.");
    }
    if (!chunk.choices.length) return; // An optional final usage-only event.
    const choice = chunk.choices[0];
    if (!choice || choice.index !== 0 || finished || !choice.delta ||
        (choice.delta.role && choice.delta.role !== "assistant") ||
        choice.delta.tool_calls || choice.delta.function_call || choice.delta.refusal) {
      throw new Error("Fireworks returned an unsupported reply.");
    }
    const content = choice.delta.content;
    if (content != null) {
      if (typeof content !== "string") throw new Error("Fireworks returned non-text content.");
      answer += content;
      if (answer.length > 16000) throw new Error("Fireworks response too large.");
      if (input.speechOnly && content) input.onText?.(answer);
    }
    if (choice.finish_reason != null) {
      if (choice.finish_reason !== "stop") throw new Error("Fireworks did not complete the reply.");
      finished = true;
    }
  }

  function line(text) {
    if (text.endsWith("\r")) text = text.slice(0, -1);
    if (!text) dispatch();
    else if (text.startsWith("data:")) data.push(text.slice(5).replace(/^ /, ""));
  }

  for await (const chunk of response.body) {
    signal.throwIfAborted();
    bytes += chunk.byteLength;
    if (bytes > 1_000_000) throw new Error("Fireworks response too large.");
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf("\n")) !== -1 && !done) {
      line(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
    }
    if (done) break;
  }
  signal.throwIfAborted();
  if (!done) {
    buffer += decoder.decode();
    if (buffer) line(buffer);
    dispatch();
  }
  if (!done || !finished || !answer.trim()) throw new Error("Fireworks did not complete the reply.");
  if (input.speechOnly) return { action: "answer", target: 0, text: answer };
  try { return JSON.parse(answer); }
  catch { throw new Error("Fireworks returned an invalid structured reply."); }
}

function connectFireworks(key, model, fetchFn = globalThis.fetch) {
  if (typeof key !== "string" || !/^[!-~]{8,512}$/.test(key)) throw new Error("Enter your Fireworks API key.");
  if (!fireworksModels.some(item => item.id === model)) throw new Error("Choose a DeepSeek 1214 model.");
  const session = new AbortController();
  return {
    close() {
      key = "";
      session.abort();
    },
    async turn(input) {
      const signal = AbortSignal.any([input.signal, session.signal, AbortSignal.timeout(90_000)]);
      signal.throwIfAborted();
      const response = await fetchFn(endpoint, {
        method: "POST",
        headers: { authorization: "Bearer " + key, "content-type": "application/json", accept: "text/event-stream" },
        redirect: "error",
        body: JSON.stringify(fireworksRequest(model, input)),
        signal,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Fireworks returned HTTP " + response.status + ". Check your Nexus key, model access and quota.");
      }
      return readFireworksStream(response, input, signal);
    },
  };
}

module.exports = { fireworksModels, connectFireworks };
