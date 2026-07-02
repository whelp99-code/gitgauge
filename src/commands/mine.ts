import { loadConfig } from '../config.js';
import { listCommits, changedFiles, parentSha } from '../git.js';
import { classifyCommit } from '../mine/heuristics.js';
import { verifyCandidate } from '../mine/verify.js';
import { makeTaskId, saveTask, type Task } from '../tasks.js';

export function mineCommand(
  repoDir: string,
  opts: { last?: number },
  log: (s: string) => void,
): { candidates: number; verified: number } {
  const cfg = loadConfig(repoDir);
  const last = opts.last ?? cfg.mine.last;
  const commits = listCommits(repoDir, last);

  let candidates = 0;
  let verified = 0;

  for (const commit of commits) {
    const files = changedFiles(repoDir, commit.sha);
    const candidate = classifyCommit(commit, files);
    if (candidate === null) {
      continue;
    }
    candidates++;
    log(`Candidate: ${candidate.subject} (${candidate.sha.slice(0, 7)})`);

    const verifyResult = verifyCandidate(repoDir, cfg, candidate);
    if (!verifyResult.ok) {
      log(`  Rejected: ${verifyResult.reason}`);
      continue;
    }

    const base = parentSha(repoDir, candidate.sha)!;
    const task: Task = {
      id: makeTaskId(candidate.sha, candidate.subject),
      baseCommit: base,
      fixCommit: candidate.sha,
      prompt: `Fix the following bug:\n\n${candidate.subject}\n\n${candidate.body}`.trim(),
      testFiles: candidate.testFiles,
      baseSuitePasses: verifyResult.baseSuitePasses,
    };
    saveTask(repoDir, task);
    log(`  Verified and saved as task ${task.id}`);
    verified++;
  }

  return { candidates, verified };
}
