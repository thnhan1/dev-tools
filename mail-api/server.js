require("dotenv").config();

const express = require("express");
const nodemailer = require("nodemailer");

const app = express();
const port = Number(process.env.PORT || 3001);
const maxBodySize = process.env.MAX_BODY_SIZE || "256kb";
const smtpPort = Number(process.env.SMTP_PORT || 1025);
const defaultFrom = process.env.MAIL_FROM || "no-reply@mysite.local";
const defaultInternalEmail = process.env.INTERNAL_EMAIL || "internal@mysite.local";

app.disable("x-powered-by");
app.use(express.json({ limit: maxBodySize, strict: true }));

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "127.0.0.1",
  port: smtpPort,
  secure: false,
  ignoreTLS: true
});

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function text(value) {
  return String(value == null ? "" : value).trim();
}

function fallbackCustomerHtml(body) {
  const firstName = escapeHtml(body.firstName);
  const lastName = escapeHtml(body.lastName);
  const jobTitle = escapeHtml(body.jobTitle);
  return `<p>Dear ${firstName} ${lastName},</p><p>Thank you for applying for ${jobTitle}. We have received your application.</p>`;
}

function fallbackInternalHtml(body) {
  const fields = ["jobTitle", "firstName", "lastName", "custEmail", "phone", "expectedSalary", "radioDemo", "checkboxDemo"];
  const rows = fields
    .filter((field) => body[field] !== undefined && body[field] !== "")
    .map((field) => {
      const value = Array.isArray(body[field]) ? body[field].join(", ") : body[field];
      return `<tr><th align=\"left\">${escapeHtml(field)}</th><td>${escapeHtml(value)}</td></tr>`;
    })
    .join("");
  return `<h2>New career form submission</h2><table>${rows}</table>`;
}

function validate(body) {
  const customerEmail = text(body.custEmail);
  const internalEmail = text(body.internalEmail) || defaultInternalEmail;
  if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    return "custEmail must be a valid email address";
  }
  if (!internalEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(internalEmail)) {
    return "internalEmail must be a valid email address";
  }
  return null;
}

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.post("/sendMail", async (req, res) => {

  console.log("Received request:", req.method, req.path, req.headers["content-type"],
    req.body
  );
  if (!req.is("application/json")) {
    return res.status(415).json({ status: "error", message: "Content-Type must be application/json" });
  }

  const body = req.body || {};
  const validationError = validate(body);
  if (validationError) {
    return res.status(400).json({ status: "error", message: validationError });
  }

  const sender = text(body.sender || body.from || defaultFrom);
  const customerEmail = text(body.custEmail);
  const internalEmail = text(body.internalEmail) || defaultInternalEmail;
  const customerHtml = text(body.custEmailHtml) || fallbackCustomerHtml(body);
  const internalHtml = text(body.interHtmlEmail) || fallbackInternalHtml(body);

  try {
    await Promise.all([
      transporter.sendMail({
        from: sender,
        to: customerEmail,
        subject: text(body.customerSubject) || "Thank you for your application",
        html: customerHtml
      }),
      transporter.sendMail({
        from: sender,
        to: internalEmail,
        replyTo: customerEmail,
        subject: text(body.internalSubject) || `New career application${body.jobTitle ? `: ${text(body.jobTitle)}` : ""}`,
        html: internalHtml
      })
    ]);
    return res.status(200).json({ status: "success" });
  } catch (error) {
    console.error("Mailpit delivery failed:", error.message);
    return res.status(502).json({ status: "error", message: "Mail server unavailable" });
  }
});

app.use((error, req, res, next) => {
  if (error.type === "entity.too.large" || error instanceof SyntaxError) {
    return res.status(400).json({ status: "error", message: "Invalid JSON payload" });
  }
  return next(error);
});

app.listen(port, () => {
  console.log(`Mail API listening on http://localhost:${port}`);
  console.log(`SMTP target: ${process.env.SMTP_HOST || "127.0.0.1"}:${smtpPort}`);
});
