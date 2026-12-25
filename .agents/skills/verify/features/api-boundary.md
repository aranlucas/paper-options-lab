# Local API boundary

The dashboard's server answers its own page on this Mac, and nothing else. It has no endpoint for orders.

## Sub-features

- Host and origin checks
- Type and size limits
- No files outside the site, no order endpoint

## How to get to it (user POV)

A user never sees this. It protects them when another web page tries to call the local server.

## Driving it with curl

Preconditions: Doctor has passed and the helpers are pasted.

1. Break it: a foreign host and a foreign origin. Expect `403` twice.

   ```sh
   v_ready && PORT_DIRECT=$(v_portless list --json | jq '.routes[0].port')
   v_code() { v_ready && curl -s -o /dev/null -w '%{http_code}\n' "$@"; }
   v_code -H 'Host: evil.example' "http://127.0.0.1:$PORT_DIRECT/api/health"
   v_code -H 'Origin: http://evil.example' -H 'Content-Type: application/json' -d '{}' "$URL/api/analyze"
   ```

2. Break it: the wrong type, a body that says it is over 2 MiB, and a request without data. Expect `415`, `413`, `400`.

   ```sh
   v_code -d '{}' "$URL/api/analyze"
   v_code -m 10 -H 'Content-Type: application/json' -H 'Content-Length: 2097153' -d '{}' "$URL/api/analyze"
   v_code -H 'Content-Type: application/json' -d '{"dataset":{},"at":"x","quantity":1,"policy":{}}' "$URL/api/analyze"
   ```

3. Break it: an order, and a file outside the site. Expect `404` twice.

   ```sh
   v_code -H 'Content-Type: application/json' -d '{}' "$URL/api/order"
   v_code --path-as-is "$URL/../../requirements.txt"
   ```

4. Leave a connection open without sending anything. The server still answers: expect `200`.

   ```sh
   v_ready && { sleep 3 | nc 127.0.0.1 "$PORT_DIRECT" > /dev/null & }
   v_code --max-time 2 "$URL/api/health"
   ```

## Gotchas

- Portless routes by host name, so step 1 sends the foreign host to the server's own port.
