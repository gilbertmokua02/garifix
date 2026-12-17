// automek.pages.dev: the public front door for Automek.
// Every request is handed to the main app (the "garifix" Worker) through a service binding named APP,
// so the app, accounts and live data are exactly the same as on garifix.garifix.workers.dev.
export async function onRequest({ request, env }) {
  if (!env.APP) return new Response("Automek is being set up. Please try again in a minute.", { status: 503 });
  return env.APP.fetch(request);
}
