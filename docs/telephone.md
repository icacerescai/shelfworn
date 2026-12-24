# Listen from a telephone

Only for who runs it from here; the installed program does not do it. The PC can let a telephone see the collection and listen to it from outside. It comes switched off. It is switched on in `config.json`, with the exact name it will come by, in small letters:

```
{ "outside": "the-pc.example.ts.net" }
```

The server stays on 127.0.0.1. Something has to bring the telephone here over HTTPS and keep that name, such as `tailscale serve --bg 47801`. **Port 47801 is the one to share**: it only lets look and listen. Port 47800 is this PC’s own, and whoever reaches it can change the folders; do not share it. It refuses whoever a proxy such as `tailscale serve` brings, but it cannot tell when something passes the connection on without saying so. `npm run serve` leaves it running with no window.

