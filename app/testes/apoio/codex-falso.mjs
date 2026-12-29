const args = process.argv.slice(2);
if (!args.includes("exec")) process.exit(1);
const emitir = evento => console.log(JSON.stringify(evento));
emitir({ type: "thread.started", thread_id: "falsa-" + process.pid });
if (args.at(-1).includes("cair")) process.exit(0);
setTimeout(() => {
  emitir({ type: "item.completed", item: { type: "agent_message", text: args[args.indexOf("--effort") + 1] } });
  emitir({ type: "turn.completed" });
}, 150);
