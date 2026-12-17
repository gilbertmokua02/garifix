# automek.pages.dev

Cloudflare Pages project that serves Automek at https://automek.pages.dev by passing every request to the `garifix` Worker.

Setup (once, in the Cloudflare dashboard):
1. Workers & Pages > Create > Pages > Connect to Git > pick this repository.
2. Project name: `automek`. Production branch: `main`. Framework preset: None.
3. Build command: (leave empty). Build output directory: `public`. Root directory: `automek-pages`.
4. Save and Deploy.
5. Project > Settings > Bindings > Add > Service binding: Variable name `APP`, Service `garifix`. Save, then Deployments > Retry deployment.

