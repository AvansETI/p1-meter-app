// Usage (in your own terminal): pnpm --filter @p1/api admin:hash
// Reads the password without echo and prints the line for `.env`.
import { hashPassword } from './password';

const stdin = process.stdin;
if (!stdin.isTTY) {
  console.error('Run this in an interactive terminal.');
  process.exit(1);
}

function ask(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    process.stderr.write(prompt);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\u0003') process.exit(130);
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stderr.write('\n');
          resolve(value);
          return;
        }
        value = ch === '\u007f' || ch === '\b' ? value.slice(0, -1) : value + ch;
      }
    };
    stdin.on('data', onData);
  });
}

const first = await ask('Admin password (min. 12 characters): ');
if (first.length < 12) {
  console.error('Too short.');
  process.exit(1);
}
if ((await ask('Repeat: ')) !== first) {
  console.error('Passwords differ.');
  process.exit(1);
}
console.log(`ADMIN_PASSWORD_HASH=${hashPassword(first)}`);
