import { test } from "node:test";
import assert from "node:assert/strict";
import { canApply, isAllowedResume, jitterMs, jobIdFromUrl, matchAnswer, searchUrl, slug } from "./guards.js";
import { Store } from "./store.js";

test("jobIdFromUrl accepts wellfound job URLs only", () => {
  assert.equal(jobIdFromUrl("https://wellfound.com/jobs/3912345-senior-backend-engineer"), "3912345");
  assert.equal(jobIdFromUrl("https://wellfound.com/jobs/3912345?x=1"), "3912345");
  assert.equal(jobIdFromUrl("https://evil.com/jobs/3912345"), null);
  assert.equal(jobIdFromUrl("https://wellfound.com/company/acme"), null);
  assert.equal(jobIdFromUrl("https://wellfound.com.evil.com/jobs/1"), null);
});

test("canApply enforces the cap", () => {
  assert.equal(canApply(9, 10), true);
  assert.equal(canApply(10, 10), false);
});

test("matchAnswer is case-insensitive, first match wins, bad regex ignored", () => {
  const rules = { "(": "x", "notice period": "30 days", "salary|compensation": "$90k" };
  assert.equal(matchAnswer("What is your Notice Period?", rules), "30 days");
  assert.equal(matchAnswer("Expected compensation", rules), "$90k");
  assert.equal(matchAnswer("Favourite colour", rules), null);
});

test("searchUrl builds role/location/remote paths", () => {
  assert.equal(searchUrl("Backend Engineer", "New York", false), "https://wellfound.com/role/l/backend-engineer/new-york");
  assert.equal(searchUrl("Backend Engineer", "ignored", true), "https://wellfound.com/role/r/backend-engineer");
  assert.equal(searchUrl("Go Dev"), "https://wellfound.com/role/go-dev");
  assert.throws(() => searchUrl("!!!"));
  assert.equal(slug("  C++ / Rust  "), "c-rust");
});

test("jitterMs stays within [base, 1.5*base]", () => {
  assert.equal(jitterMs(1000, () => 0), 1000);
  assert.equal(jitterMs(1000, () => 1), 1500);
});

test("isAllowedResume validates type and size", () => {
  assert.equal(isAllowedResume("cv.pdf", 1000), null);
  assert.match(isAllowedResume("cv.exe", 1000)!, /pdf/);
  assert.match(isAllowedResume("cv.pdf", 0)!, /empty/);
  assert.match(isAllowedResume("cv.pdf", 11 * 1024 * 1024)!, /10 MB/);
});

test("Store: dedupe, daily count, newest-first list", () => {
  const s = new Store(":memory:");
  const base = { url: "u", title: "t", company: null, note: null };
  const today = new Date("2026-12-18T10:00:00Z");
  s.record({ ...base, job_id: "1", status: "submitted" }, today);
  s.record({ ...base, job_id: "2", status: "submitted" }, new Date("2026-12-17T23:59:00Z"));
  s.record({ ...base, job_id: "3", status: "draft" }, today);
  assert.equal(s.has("1"), true);
  assert.equal(s.has("9"), false);
  assert.equal(s.countToday(today), 1);
  assert.equal(s.list(10)[0].job_id === "1" || s.list(10)[0].job_id === "3", true);
  s.close();
});
