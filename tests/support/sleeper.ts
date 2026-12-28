import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

// Stands between the app and PostgreSQL, and behaves like a database that falls asleep. The first connection wakes it,
// and everybody waits until it is awake.
export async function startSleeper({ port, database, wakeTakes }: { port: number; database: number; wakeTakes: number }) {
  // One promise for each sleep, and null while it sleeps and nobody asked yet. It is done when the database is awake.
  let awake: Promise<void> | null = null;
  let asked = 0;
  const sockets = new Set<Socket>();

  const server = createServer(async (socket) => {
    asked += 1;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket)).on('error', () => socket.destroy());
    awake ??= new Promise((done) => setTimeout(done, wakeTakes));
    await awake;
    if (socket.destroyed) return;
    const inside = connect(database, 'localhost');
    inside.on('error', () => socket.destroy()).on('close', () => socket.destroy());
    socket.on('close', () => inside.destroy());
    socket.pipe(inside).pipe(socket);
  });
  await new Promise<void>((done) => server.listen(port, 'localhost', done));

  return {
    port: (server.address() as AddressInfo).port,
    sleep() {
      for (const socket of sockets) socket.destroy();
      awake = null;
      asked = 0;
    },
    // How many connections were asked for since it fell asleep.
    asked: () => asked,
    async stop() {
      for (const socket of sockets) socket.destroy();
      await new Promise((done) => server.close(done));
    },
  };
}
