import { build } from "./app.mjs";

const server = await build(
  {
    logger: true,
  },
  {},
);

// Run the server!
server.listen({ host: "0.0.0.0", port: 3000 }, function (err, address) {
  if (err) {
    server.log.error(err);
    process.exit(1);
  }
});
