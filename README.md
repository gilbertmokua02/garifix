# GariFix

On-demand car help for Thika, Kenya. Clients request verified mechanics, towing, tyres, batteries, electrical and body work nearby, see the fundi coming on a live map, approve an itemised quote and pay the fundi directly after the job. Fundis get nearby jobs and build a profile with work photos and reviews.

- **Live app (Cloudflare):** see [SETUP.md](SETUP.md) to connect it. It uses real accounts, SMS codes and live data.
- **Demo (GitHub Pages):** https://gilbertmokua02.github.io/garifix/. Data stays on each phone there.

The same `index.html` works in both places: it uses the live server when `/api/health` answers, and otherwise runs as an on-device demo.
