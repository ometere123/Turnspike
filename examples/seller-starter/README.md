# Standalone Turnspike seller

Copy server.mjs into a Node 22 project. Run npm install express@4 @turnspike-qie/middleware@0.1.0. The owner decision record documents that middleware release. A versioned package tarball provided by a Turnspike operator also works with npm install ./turnspike-qie-middleware.tgz.

Configure RPC_URL, CHAIN_ID, QUSDC_ADDRESS, ALLOWANCE_ADDRESS, MERCHANT_ADDRESS, HMAC_SECRET and DB_PATH. Generate a unique 32-byte random HMAC secret in your local secret manager. Keep DB_PATH on a persistent volume with restricted filesystem permissions. Start with node --env-file=.env server.mjs. Put the seller behind HTTPS.

GET /status-count quotes 0.001000 QUSDC and returns the process uptime in seconds after verified settlement. Replace the handler with your real read-only resource. In the directory, register the same HTTPS path, chain, wallet, price and resource ID status-count, with output fields {"middlewareProcessUptimeSeconds":{"type":"integer"}}. Serve the registration token at the exact well-known path provided by the onboarding form.

For payment inspection, use the transaction hash on the configured chain and filter the vault Paid event by your receiving address. Use the private middleware SQLite store to distinguish paid, delivered and failed delivery. Query only the needed fields and never export secret proof material. Delivery state is a seller-side record. Submitted transactions without a receipt are pending. A missing local row does not establish a refund.

For an existing delivery database, open a read-only shell and request status metadata for the configured receiving address. Replace the address and store path with your own:

```sql
SELECT requestId, resourceId, priceBase, state, txHash, responseStatus
FROM payments
WHERE lower(merchant) = lower('0xYOUR_RECEIVING_ADDRESS')
ORDER BY updatedAt DESC
LIMIT 50;
```

DELIVERED means the middleware stored the resource. PAID_CONFIRMED and DELIVERING still need delivery. REJECTED may indicate a receipt validation failure, so check the actual transaction and configured vault before interpreting it. SQLite contains private payment metadata. Restrict this workflow to the seller's operator.
