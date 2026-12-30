using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "portability", worker = .portabilityWorker),
  ],
);

const portabilityWorker :Workerd.Worker = (
  compatibilityDate = "2026-12-01",
  modules = [
    (name = "test/workerd.test.mjs", esModule = embed "workerd.test.mjs"),
    (name = "index.mjs", esModule = embed "../index.mjs"),
    (name = "registry/index.mjs", esModule = embed "../registry/index.mjs"),
    (name = "registry/ai-clients.json", json = embed "../registry/ai-clients.json"),
    (name = "registry/oauth-providers.json", json = embed "../registry/oauth-providers.json"),
  ],
);
