import { describe, expect, it } from "vitest";
import { generateCandidates, patternOf, slug } from "@/lib/emailfinder/patterns";
import { isDisposableDomain, isRoleAddress } from "@/lib/emailfinder/roles";

const addrs = (c: { address: string }[]) => c.map((x) => x.address);

describe("patterns", () => {
  it("returns the best four by prior, first.last leading", () => {
    expect(addrs(generateCandidates({ first: "Asha", last: "Rao" }, "x.test"))).toEqual(["asha.rao@x.test", "asha@x.test", "asharao@x.test", "arao@x.test"]);
  });

  it("strips diacritics and punctuation", () => {
    expect(slug("Zoë Ångström-O'Neil")).toBe("zoeangstromoneil");
    expect(slug("Søren Łukasz")).toBe("sorenlukasz");
    expect(addrs(generateCandidates({ first: "José", last: "Núñez" }, "x.test"))[0]).toBe("jose.nunez@x.test");
  });

  it("gives a single-name founder only the first name", () => {
    expect(addrs(generateCandidates({ first: "Sridhar", last: null }, "x.test"))).toEqual(["sridhar@x.test"]);
    expect(addrs(generateCandidates({ first: "Sridhar", last: "" }, "x.test"))).toEqual(["sridhar@x.test"]);
  });

  it("tries a compound last name joined and by its final word", () => {
    const all = addrs(generateCandidates({ first: "Mia", last: "de Souza" }, "x.test", null, 20));
    expect(all).toContain("mia.desouza@x.test");
    expect(all).toContain("mia.souza@x.test");
    expect(all.indexOf("mia.desouza@x.test")).toBeLessThan(all.indexOf("mia.souza@x.test"));
    expect(new Set(all).size).toBe(all.length);
  });

  it("puts the learned pattern first with a higher prior", () => {
    const c = generateCandidates({ first: "Asha", last: "Rao" }, "x.test", "{f}{last}");
    expect(c[0]).toMatchObject({ address: "arao@x.test", pattern: "{f}{last}" });
    expect(c[0]!.prior).toBeGreaterThan(c[1]!.prior);
    expect(c).toHaveLength(4);
  });

  it("ignores a learned pattern that needs a last name the founder lacks", () => {
    expect(addrs(generateCandidates({ first: "Sridhar" }, "x.test", "{first}.{last}"))).toEqual(["sridhar@x.test"]);
  });

  it("drops names with nothing usable", () => {
    expect(generateCandidates({ first: "李", last: "雷" }, "x.test")).toEqual([]);
  });

  it("recognises which pattern a local part follows", () => {
    expect(patternOf("asha.rao", { first: "Asha", last: "Rao" })).toBe("{first}.{last}");
    expect(patternOf("arao", { first: "Asha", last: "Rao" })).toBe("{f}{last}");
    expect(patternOf("mia.souza", { first: "Mia", last: "de Souza" })).toBe("{first}.{last}");
    expect(patternOf("info", { first: "Asha", last: "Rao" })).toBeNull();
  });
});

describe("roles and disposable domains", () => {
  it("flags shared mailboxes and throwaway domains", () => {
    expect(isRoleAddress("careers@x.test")).toBe(true);
    expect(isRoleAddress("Info@x.test")).toBe(true);
    expect(isRoleAddress("asha@x.test")).toBe(false);
    expect(isDisposableDomain("mailinator.com")).toBe(true);
    expect(isDisposableDomain("a.mailinator.com")).toBe(true);
    expect(isDisposableDomain("x.test")).toBe(false);
  });
});
