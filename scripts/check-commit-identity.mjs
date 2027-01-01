#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BLOCKED_EMAILS = new Set(["hello@grafikui.com"]);
const ZERO_SHA = "0000000000000000000000000000000000000000";

function refExists(ref) {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", ref], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function revParse(ref) {
  return execFileSync("git", ["rev-parse", ref], {
    encoding: "utf8",
  }).trim();
}

function resolveGitRange(explicitRange) {
  if (explicitRange) {
    const [base, head] = explicitRange.split("..");
    if (base === ZERO_SHA) {
      return refExists("HEAD~1") ? "HEAD~1..HEAD" : head || "HEAD";
    }
    return explicitRange;
  }

  if (refExists("origin/main") && revParse("origin/main") !== revParse("HEAD")) {
    return "origin/main..HEAD";
  }

  if (refExists("HEAD~1")) {
    return "HEAD~1..HEAD";
  }

  return "HEAD";
}

function readCommitsFromGit(range) {
  const output = execFileSync(
    "git",
    ["log", "--format=%H%x09%ae%x09%ce%x09%s", range],
    { encoding: "utf8" },
  );
  return output;
}

export function parseCommitLines(raw) {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [sha = "", authorEmail = "", committerEmail = "", ...subjectParts] =
        line.split("\t");
      return {
        sha: sha.trim(),
        authorEmail: authorEmail.trim(),
        committerEmail: committerEmail.trim(),
        subject: subjectParts.join("\t").trim(),
      };
    });
}

export function findBlockedCommits(commits) {
  const violations = [];

  for (const commit of commits) {
    const authorBlocked = BLOCKED_EMAILS.has(commit.authorEmail.toLowerCase());
    const committerBlocked = BLOCKED_EMAILS.has(
      commit.committerEmail.toLowerCase(),
    );

    if (authorBlocked || committerBlocked) {
      const roles = [];
      if (authorBlocked) roles.push(`author <${commit.authorEmail}>`);
      if (committerBlocked) roles.push(`committer <${commit.committerEmail}>`);

      violations.push({
        sha: commit.sha,
        subject: commit.subject,
        roles,
      });
    }
  }

  return violations;
}

function main() {
  const args = process.argv.slice(2);
  const useStdin = args.includes("--stdin");
  const rangeArg = args.find((arg) => !arg.startsWith("-")) ?? process.env.COMMIT_RANGE;

  let raw;
  let sourceLabel;

  if (useStdin) {
    raw = readFileSync(0, "utf8");
    sourceLabel = "stdin";
  } else {
    const range = resolveGitRange(rangeArg);
    raw = readCommitsFromGit(range);
    sourceLabel = range;
  }

  const commits = parseCommitLines(raw);
  const violations = findBlockedCommits(commits);

  if (violations.length > 0) {
    console.error(
      `Commit identity check failed (${violations.length} disallowed commit(s) in ${sourceLabel}):`,
    );
    for (const v of violations) {
      const shortSha = v.sha.slice(0, 7) || "unknown";
      console.error(`  - ${shortSha}: ${v.roles.join(", ")} (${v.subject})`);
    }
    console.error(
      "Use a public GitHub noreply email (e.g. <id>+<user>@users.noreply.github.com) instead of hello@grafikui.com.",
    );
    process.exit(1);
  }

  console.log(
    `Commit identity check passed (${commits.length} commit(s) inspected in ${sourceLabel}).`,
  );
}

main();
