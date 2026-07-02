#!/usr/bin/env node
import { Command } from 'commander';
import { initCommand } from './commands/init.js';
import { mineCommand } from './commands/mine.js';
import { runCommand } from './commands/run.js';
import { reportCommand } from './commands/report.js';

const program = new Command('gitgauge');

program
  .command('init')
  .description('Initialize gitgauge configuration file')
  .action(() => {
    try {
      const paths = initCommand(process.cwd());
      for (const p of paths) {
        console.log(`Created ${p}`);
      }
    } catch (err) {
      console.error((err as Error).message);
      process.exit(1);
    }
  });

program
  .command('mine')
  .description('Mine fail-to-pass tasks from git history')
  .option('--last <n>', 'Number of recent commits to scan', parseInt)
  .action((opts: { last?: number }) => {
    try {
      const result = mineCommand(process.cwd(), { last: opts.last }, console.log);
      console.log(`\nMining complete: ${result.candidates} candidates, ${result.verified} verified.`);
    } catch (err) {
      console.error((err as Error).message);
      process.exit(1);
    }
  });

program
  .command('run')
  .description('Run agents against mined tasks')
  .requiredOption('-c, --config <file...>', 'Agent configuration file(s)')
  .option('--task <id>', 'Run only a specific task by ID')
  .action((opts: { config: string[]; task?: string }) => {
    try {
      const results = runCommand(process.cwd(), { configs: opts.config, task: opts.task }, console.log);
      console.log(`\nRun complete: ${results.length} result(s).`);
    } catch (err) {
      console.error((err as Error).message);
      process.exit(1);
    }
  });

program
  .command('report')
  .description('Show results summary')
  .option('--all', 'Show results from all runs instead of latest only')
  .action((opts: { all?: boolean }) => {
    try {
      const table = reportCommand(process.cwd(), { all: opts.all });
      console.log(table);
    } catch (err) {
      console.error((err as Error).message);
      process.exit(1);
    }
  });

program.parse();
