#!/usr/bin/env node
/**
 * Prompt by NoJuo — Console AI Assistant
 */

import chalk from "chalk";
import fetch from "node-fetch";
import * as readline from "readline";
import Conf from "conf";

// ── Config (persists token & server URL between sessions) ────────────────────
const config = new Conf({ projectName: "prompt-nojuo" });

const SERVER_URL = config.get("serverUrl") || "http://localhost:3000";

// ── UI helpers ────────────────────────────────────────────────────────────────
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

function banner() {
  console.log();
  console.log(chalk.bgBlue.white.bold("  Prompt  ") + chalk.dim("  by NoJuo"));
  console.log(chalk.dim("  Type /help for commands\n"));
}

function help() {
  console.log(chalk.blue("─".repeat(40)));
  console.log(chalk.cyan("/help   ") + "Show this message");
  console.log(chalk.cyan("/clear  ") + "Clear conversation history");
  console.log(chalk.cyan("/logout ") + "Log out");
  console.log(chalk.cyan("/exit   ") + "Quit Prompt");
  console.log(chalk.blue("─".repeat(40)));
  console.log();
}

// ── Auth ──────────────────────────────────────────────────────────────────────
async function login() {
  console.log(chalk.bold("\nWelcome to Prompt by NoJuo"));
  const action = await ask("  [L]ogin or [R]egister? ").then((a) => a.trim().toLowerCase());

  const username = await ask("  Username: ");
  const password = await ask("  Password: ");

  const endpoint = action === "r" ? "/auth/register" : "/auth/login";

  try {
    const res = await fetch(`${SERVER_URL}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Auth failed");
    config.set("token", data.token);
    config.set("username", data.username);
    console.log(chalk.green(`\n  Logged in as ${data.username}\n`));
    return data.token;
  } catch (err) {
    console.log(chalk.red(`\n  Error: ${err.message}\n`));
    return login(); // retry
  }
}

// ── Chat ──────────────────────────────────────────────────────────────────────
async function streamChat(token, messages) {
  const res = await fetch(`${SERVER_URL}/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ messages }),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || "Server error");
  }

  let fullText = "";
  process.stdout.write(chalk.blue.bold("Prompt  "));

  // Parse SSE stream
  for await (const chunk of res.body) {
    const lines = chunk.toString().split("\n");
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const payload = line.slice(6).trim();
      if (payload === "[DONE]") break;
      try {
        const { text, error } = JSON.parse(payload);
        if (error) throw new Error(error);
        if (text) {
          process.stdout.write(text);
          fullText += text;
        }
      } catch {}
    }
  }

  process.stdout.write("\n\n");
  return fullText;
}

// ── Main loop ─────────────────────────────────────────────────────────────────
async function main() {
  banner();

  // Check for saved token
  let token = config.get("token");
  if (!token) token = await login();

  const history = [];

  while (true) {
    let input;
    try {
      input = await ask(chalk.green.bold("You  "));
    } catch {
      console.log(chalk.dim("\nGoodbye!"));
      break;
    }

    input = input.trim();
    if (!input) continue;

    const cmd = input.toLowerCase();
    if (cmd === "/exit" || cmd === "/quit") {
      console.log(chalk.dim("Goodbye!"));
      break;
    }
    if (cmd === "/help") { help(); continue; }
    if (cmd === "/clear") { history.length = 0; console.log(chalk.dim("History cleared.\n")); continue; }
    if (cmd === "/logout") {
      config.delete("token");
      config.delete("username");
      token = await login();
      continue;
    }

    history.push({ role: "user", content: input });

    try {
      const reply = await streamChat(token, history);
      history.push({ role: "assistant", content: reply });
    } catch (err) {
      // Token expired — re-login
      if (err.message.includes("expired") || err.message.includes("Invalid")) {
        console.log(chalk.yellow("  Session expired, please log in again.\n"));
        config.delete("token");
        token = await login();
      } else {
        console.log(chalk.red(`  Error: ${err.message}\n`));
        history.pop();
      }
    }
  }

  rl.close();
}

main();
