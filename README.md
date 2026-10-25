This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Chat connector

Claude can create and edit causal loop diagrams through an MCP connector. The diagrams are stored on the server and open and sync on the site at `/d/{id}`. The design is in [`docs/specs/2026-10-24-chat-connector-design.md`](docs/specs/2026-10-24-chat-connector-design.md).

- `/connect` explains how to add the connector in Claude. The MCP endpoint is `${PUBLIC_BASE_URL}/mcp`.
- `/privacy` states what is stored and for how long.

Environment variables:

- `PUBLIC_BASE_URL`: the public origin, for example `https://loops.thijsmorlion.com`, without a trailing slash. Required in production; in production, requests on a `*.vercel.app` host are redirected to it by `src/proxy.ts`.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: the Upstash Redis store. Required in production. Without them outside production, an in-memory store is used.
- Alert: when the daily creation limit trips, `create_diagram` logs the fixed line `daily-create-fuse-tripped` (a warning, no content). Match that exact string in a Vercel log alert.
- Previews: when `VERCEL_ENV` is `preview`, links use `https://${VERCEL_BRANCH_URL}` (or `VERCEL_URL`), whatever `PUBLIC_BASE_URL` says.
- Logs: one line per MCP tool call, `mcp: tool=<name> outcome=<ok|error|failed> bytes=<diagram size>`; nothing else about the call.
- Optional limits: `LIMIT_DIAGRAM_WRITE_PER_MIN`, `LIMIT_DAILY_CREATE`, `LIMIT_SITE_IP_PER_MIN`, `LIMIT_SITE_404_PER_HOUR`.
- Optional alert: `ALERT_WEBHOOK_URL` gets one plain-text POST per day when the daily cap on new diagrams trips (an [ntfy.sh](https://ntfy.sh) topic URL works).

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
