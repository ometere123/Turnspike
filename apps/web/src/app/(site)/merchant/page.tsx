import Link from "next/link";
import { MerchantRegistration } from "@/components/site/merchant-registration";
import { repoFile } from "@/lib/config";
export default function MerchantPage(){return <div className="container max-w-4xl space-y-6 py-12">
  <h1 className="h-section">Sell API access</h1>
  <p className="lead">Price an HTTPS resource in QUSDC. Turnspike middleware issues a request-bound quote and delivers the resource after verifying vault settlement.</p>
  <ol className="list-decimal space-y-3 pl-5">
    <li>Install <code>npm install express@4 @turnspike-qie/middleware@0.1.0</code>. If the package is unavailable in your registry, use a packed middleware release from the repository.</li>
    <li>Set your receiving address and chain settings on your server. Generate 32 random bytes for the HMAC secret and store them in your deployment secret manager.</li>
    <li>Mount a paid, idempotent GET handler. Keep the SQLite delivery store on a persistent volume and run reconciliation.</li>
    <li>Submit your definition, sign the wallet challenge, and publish the endpoint control token for operator inspection. The operator checks payment compatibility before publication.</li>
  </ol>
  <p><a className="underline" href={repoFile("examples/seller-starter")}>Standalone seller starter</a> · <Link className="underline" href="/developers">Developer guide</Link> · <Link className="underline" href="/services">Service directory</Link></p>
  <MerchantRegistration/>
</div>;}
