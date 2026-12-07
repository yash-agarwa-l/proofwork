import { expect, it } from "vitest";
import { ruleBasedExtract, valueInText } from "@/lib/intake/extract";

const values = (text: string, kind: string) => ruleBasedExtract(text).facts.filter((f) => f.kind === kind).map((f) => f.value);

it("does not turn Google Summer of Code into a job at Google", () => {
  const cv = "Riya Kapoor\nEXPERIENCE\nGoogle Summer of Code 2025 contributor\nSoftware Intern, Razorpay\n";
  expect(values(cv, "company")).toEqual(["Razorpay"]);
  expect(values(cv, "community")).toEqual(["Google Summer of Code"]);
});

it("does not treat a company named in a project as an employer", () => {
  expect(values("Riya Kapoor\nPROJECTS\nCheckout page with Razorpay payments\nSKILLS\nReact\n", "company")).toEqual([]);
});

it("refuses a value that the CV never mentions", () => {
  const cv = "Software Intern, Razorpay. B.E., TIET";
  expect(valueInText("company", "Google", cv)).toBe(false);
  expect(valueInText("company", "Razorpay", cv)).toBe(true);
  expect(valueInText("education", "Thapar Institute of Engineering & Technology", cv)).toBe(true);
  expect(valueInText("achievement", "Won a national award", cv)).toBe(false);
});
