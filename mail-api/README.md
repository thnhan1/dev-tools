# My Site Mail API

Local Express API used by the AEM career form. It sends two messages through Mailpit:

- `custEmailHtml` to `custEmail`
- `interHtmlEmail` to `internalEmail`

If either HTML field is omitted, the API generates a small fallback message from the submitted form fields.

## Run

Mailpit must expose SMTP on `localhost:1025`; its web UI is normally at `http://localhost:8025/`.

```sh
npm install
cp .env.example .env
npm start
```

The API listens at `http://localhost:3001`. AEM is configured to call `POST /sendMail`.

## Request example

```sh
curl -X POST http://localhost:3001/sendMail \\
  -H 'Content-Type: application/json' \\
  -d '{
    "sender": "no-reply@mysite.local",
    "custEmail": "candidate@example.com",
    "internalEmail": "recruiting@mysite.local",
    "custEmailHtml": "<p>Thank you for applying.</p>",
    "interHtmlEmail": "<p>New application received.</p>"
  }'
```
