import { loadConfig } from '../config.js';
import { listCommits, changedFiles, parentSha, showCommitDiff, showFileAt } from '../git.js';
import { classifyCommit, classifyPromptQuality } from '../mine/heuristics.js';
import { verifyCandidate } from '../mine/verify.js';
import { makeTaskId, saveTask, type Task } from '../tasks.js';
import { rewriteTaskPrompt, RewriteError } from '../mine/rewrite.js';

export function mineCommand(
  repoDir: string,
  opts: {
    last?: number;
    requireBody?: boolean;
    rewritePrompts?: boolean;
    rewriteModel?: string;
  },
  log: (s: string) => void,
): { candidates: number; verified: number; rich: number; titleOnly: number } {
  const cfg = loadConfig(repoDir);
  const last = opts.last ?? cfg.mine.last;
  const commits = listCommits(repoDir, last);

  let candidates = 0;
  let verified = 0;
  let rich = 0;
  let titleOnly = 0;

  for (const commit of commits) {
    const files = changedFiles(repoDir, commit.sha);
    const candidate = classifyCommit(commit, files);
    if (candidate === null) {
      continue;
    }
    candidates++;
    log(`Candidate: ${candidate.subject} (${candidate.sha.slice(0, 7)})`);

    const quality = classifyPromptQuality(candidate.subject, candidate.body);

    if (opts.requireBody && quality === 'title-only') {
      log(`  Skipped (title-only): ${candidate.subject}`);
      continue;
    }

    log(`Verifying ${candidate.sha.slice(0, 7)} ${candidate.subject}...`);
    const verifyResult = verifyCandidate(repoDir, cfg, candidate);
    if (!verifyResult.ok) {
      log(`  Rejected: ${verifyResult.reason}`);
      continue;
    }

    const base = parentSha(repoDir, candidate.sha)!;
    const originalPrompt = `Fix the following bug:\n\n${candidate.subject}\n\n${candidate.body}`.trim();
    let taskPrompt = originalPrompt;

    if (opts.rewritePrompts) {
      const rewriteModel = opts.rewriteModel ?? 'haiku';
      const sourceDiff = showCommitDiff(repoDir, candidate.sha, candidate.sourceFiles);
      const testParts: string[] = [];
      for (const tf of candidate.testFiles) {
        const content = showFileAt(repoDir, candidate.sha, tf);
        if (content !== null) {
          testParts.push(content);
        }
      }
      const testContent = testParts.join('\n\n');
      try {
        const rewritten = rewriteTaskPrompt(
          {
            subject: candidate.subject,
            body: candidate.body,
            sourceDiff,
            testContent,
          },
          {
            model: rewriteModel,
            bin: process.env.GITGAUGE_CLAUDE_BIN ?? 'claude',
            timeoutMs: cfg.timeouts.adapter,
          },
        );
        taskPrompt = rewritten;
      } catch (err) {
        if (err instanceof RewriteError) {
          log(`  Rewrite failed, keeping original prompt: ${(err as Error).message}`);
        } else {
          throw err;
        }
      }
    }

    const task: Task = {
      id: makeTaskId(candidate.sha, candidate.subject),
      baseCommit: base,
      fixCommit: candidate.sha,
      prompt: taskPrompt,
      testFiles: candidate.testFiles,
      baseSuitePasses: verifyResult.baseSuitePasses,
      promptQuality: quality,
    };
    if (opts.rewritePrompts && taskPrompt !== originalPrompt) {
      task.originalPrompt = originalPrompt;
    }
    saveTask(repoDir, task);
    log(`  Verified and saved as task ${task.id}`);
    verified++;
    if (quality === 'rich') {
      rich++;
    } else {
      titleOnly++;
    }
  }

  return { candidates, verified, rich, titleOnly };
}


