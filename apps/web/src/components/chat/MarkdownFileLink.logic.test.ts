import { expect, it } from "vite-plus/test";

import { opensInSystemBrowser } from "./MarkdownFileLink.logic";

it("sends only local HTML files to the system browser", () => {
  expect(opensInSystemBrowser("/home/me/report.html")).toBe(true);
  expect(opensInSystemBrowser("docs/INDEX.HTM#top")).toBe(true);
  expect(opensInSystemBrowser("/home/me/report.pdf")).toBe(false);
  expect(opensInSystemBrowser("/home/me/report.html.md")).toBe(false);
});
