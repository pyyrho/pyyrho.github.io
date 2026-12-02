let pipe, Streamer;
const progress = (text) => postMessage({ type: "progress", text });
self.onmessage = async ({ data: messages }) => {
  try {
    if (!pipe) {
      progress("Preparando o modelo local…");
      const lib = await import(
        "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.3/dist/transformers.min.js"
      );
      lib.env.allowLocalModels = false;
      lib.env.backends.onnx.wasm.numThreads = 1;
      Streamer = lib.TextStreamer;
      pipe = await lib.pipeline(
        "text-generation",
        "onnx-community/Qwen2.5-0.5B-Instruct",
        {
          device: "wasm",
          dtype: "q8",
          progress_callback: (e) => {
            if (e.status === "progress" && e.total > 1000000)
              progress(
                "Carregando " +
                  e.file.split("/").pop() +
                  " · " +
                  Math.round(e.progress) +
                  "%",
              );
          },
        },
      );
    }
    progress("Gerando no dispositivo…");
    const streamer = new Streamer(pipe.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (text) => postMessage({ type: "text", text }),
    });
    await pipe(messages, { max_new_tokens: 320, do_sample: false, streamer });
    postMessage({ type: "done" });
  } catch (e) {
    postMessage({
      type: "error",
      text: "Não foi possível executar o modelo local. Confira a conexão e o espaço disponível, ou selecione Nuvem.",
    });
  }
};
