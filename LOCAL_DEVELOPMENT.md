# Local development

The local launcher starts the backend and frontend in separate windows and uses the `.env` files already in each project folder. It does not set or copy environment variables.

## Configure and start

- Backend settings: `Muthoot-Backend-main/.env`
- Frontend settings: `Muthoot_Dashboard-master/.env`
- Set the frontend URLs to `API_URL=http://localhost:5002` and `SOCKET_URL=http://localhost:5002` to use the local backend. Remove any literal backslashes before `http` if present.
- Ensure the backend `.env` uses the intended MongoDB and MQTT endpoints. The local backend will use those settings as written.
- Run `run-local.cmd` from this folder. Restart both servers after changing `.env` values.

The frontend is at http://127.0.0.1:3000 and the backend should listen on port 5002. If the browser reports `ERR_CONNECTION_REFUSED` for port 5002, the backend is not listening there; check its terminal for startup errors.

## Production connections

With production MongoDB or MQTT endpoints in the backend `.env`, the local backend can read or write production data, receive live device messages, and publish hardware commands through the dashboard. This launcher does not disable those behaviors. Use the application carefully and stop both processes with Ctrl+C when finished.

## Offline backend checks

From this folder:

```powershell
cd Muthoot-Backend-main
npm.cmd test
```

These unit tests do not verify MongoDB or MQTT connectivity.

## Cloudflare Pages

The frontend project is `Muthoot_Dashboard-master`.

- Root directory: `Muthoot_Dashboard-master`
- Build command: `npm run generate`
- Build output directory: `dist`
- Production variables: `API_URL=https://api.watchguardian.net`, `SOCKET_URL=https://api.watchguardian.net`

Follow [DEPLOYMENT.md](DEPLOYMENT.md) before deploying production changes.
