import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  { ignores: [".next/**", "node_modules/**", "db/migrations/**", "next-env.d.ts"] },
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["lib/mail/send.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "nodemailer", message: "Only lib/mail/send.ts may send mail." }] }],
    },
  },
];

export default config;
