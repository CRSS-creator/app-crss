This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## CRM proposal mail automation

Set this server-side environment variable to connect the CRM proposal mail button with n8n:

```bash
N8N_CRM_OFFER_MAIL_WEBHOOK_URL=https://your-n8n-webhook-url
```

The CRM sends only the tracked proposal link and customer context to n8n. The email body and HTML signature should be handled in the n8n workflow template.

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

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.


## Regression checks

Use Node.js 24 and run `npm ci`, `npm run check`, and `npm run build` before publishing changes. New tests under `tests/` are discovered automatically. See [docs/TESTING.md](docs/TESTING.md) for the module matrix, GitHub Actions, browser/staging checks, and known coverage limits. Repository-wide agent requirements are in [AGENTS.md](AGENTS.md).


## Browser regression (Chromium)

Install once with `npx playwright install chromium`, then run `npm run check:all`. The browser suite uses fictional local data, isolated `.next-e2e` build output and no production services. See [docs/TESTING.md](docs/TESTING.md) for scenarios, safety boundaries, reports and CI.
