// Entry point of the container. The lab only listens on loopback and checks Host and Origin, so a small
// forwarder publishes it; publish the port of the forwarder on 127.0.0.1 of the host only.
import http from 'node:http';
import { createApp } from '../server.mjs';
import { readConfig } from '../lib/config.mjs';

const config = readConfig();
createApp({ config }).listen(config.port, '127.0.0.1');

http.createServer((request, response) => {
  const headers = { ...request.headers };
  // A click on a link of another localhost port is "same-site": allowed for opening the start page only.
  if (request.method === 'GET' && request.url === '/' && headers['sec-fetch-mode'] === 'navigate') delete headers['sec-fetch-site'];
  request.pipe(http.request({ host: '127.0.0.1', port: config.port, method: request.method, path: request.url, headers }, (up) => {
    response.writeHead(up.statusCode, up.headers);
    up.pipe(response);
  }).on('error', () => { response.writeHead(502); response.end(); }));
}).listen(Number(process.env.FORWARD_PORT) || 8080, '0.0.0.0', () => console.log(`DocXtractor Lab: http://localhost:${config.port}`));
