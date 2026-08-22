#!/usr/bin/env bun
import { check } from "./check.js";
import { init } from "./init.js";

const [command, ...rest] = process.argv.slice(2);
const cwd = process.cwd();

if (command === "init") process.exit(init(cwd, rest));
if (command === "check") process.exit(check(cwd));
console.error("usage: f0rbit-lint <init [--force] [--lang <list>] | check>");
process.exit(1);
