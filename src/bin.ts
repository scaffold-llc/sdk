#!/usr/bin/env node
import { run } from "./cli.js";

const { process } = globalThis as unknown as { process: { argv: string[]; exitCode?: number } };
process.exitCode = await run(process.argv.slice(2), (line) => console.log(line));
