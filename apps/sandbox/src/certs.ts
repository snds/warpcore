import { generateKeyPairSync, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { type SecureContext, createSecureContext } from "node:tls";
import forge from "node-forge";

const HOUR = 60 * 60 * 1000;

/**
 * One per VM, made when it starts and gone when it stops. The VM trusts its certificate, so the gate can read
 * what the VM sends to a listed source. Its key never leaves the manager, so nothing in the VM can make
 * certificates of its own.
 */
export class CertificateAuthority {
  readonly certPem: string;
  private readonly caKey: forge.pki.rsa.PrivateKey;
  private readonly caCert: forge.pki.Certificate;
  private readonly leafKeyPem: string;
  private readonly leafPublic: forge.pki.rsa.PublicKey;
  private readonly contexts = new Map<string, SecureContext>();

  constructor(name: string, private readonly lifetimeMs = 48 * HOUR) {
    const ca = generateKeyPairSync("rsa", { modulusLength: 2048 });
    this.caKey = forge.pki.privateKeyFromPem(ca.privateKey.export({ type: "pkcs1", format: "pem" }).toString()) as forge.pki.rsa.PrivateKey;
    const caPublic = forge.pki.publicKeyFromPem(ca.publicKey.export({ type: "spki", format: "pem" }).toString()) as forge.pki.rsa.PublicKey;
    const subject = [{ name: "commonName", value: `Warpcore sandbox ${name}` }];
    this.caCert = this.sign(caPublic, subject, [
      { name: "basicConstraints", cA: true, pathLenConstraint: 0, critical: true },
      { name: "keyUsage", keyCertSign: true, cRLSign: true, critical: true },
      { name: "subjectKeyIdentifier" },
    ]);
    this.certPem = forge.pki.certificateToPem(this.caCert);

    // One key for every host's certificate: they're all for this VM, and live as long as it does.
    const leaf = generateKeyPairSync("rsa", { modulusLength: 2048 });
    this.leafKeyPem = leaf.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
    this.leafPublic = forge.pki.publicKeyFromPem(leaf.publicKey.export({ type: "spki", format: "pem" }).toString()) as forge.pki.rsa.PublicKey;
  }

  /** The certificate the gate shows the VM for `host`. */
  contextFor(host: string): SecureContext {
    const known = this.contexts.get(host);
    if (known) return known;
    const context = createSecureContext(this.credentialsFor(host));
    this.contexts.set(host, context);
    return context;
  }

  /** The key and certificate chain for `host`, as PEM. */
  credentialsFor(host: string): { key: string; cert: string } {
    const altName = isIP(host) ? { type: 7, ip: host } : { type: 2, value: host };
    const cert = this.sign(this.leafPublic, [{ name: "commonName", value: host }], [
      { name: "basicConstraints", cA: false, critical: true },
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true, critical: true },
      { name: "extKeyUsage", serverAuth: true },
      { name: "subjectAltName", altNames: [altName] },
    ]);
    return { key: this.leafKeyPem, cert: forge.pki.certificateToPem(cert) + this.certPem };
  }

  private sign(key: forge.pki.rsa.PublicKey, subject: forge.pki.CertificateField[], extensions: unknown[]): forge.pki.Certificate {
    const cert = forge.pki.createCertificate();
    cert.publicKey = key;
    // Positive, so no leading byte has the top bit set.
    cert.serialNumber = `01${randomBytes(15).toString("hex")}`;
    const now = Date.now();
    cert.validity.notBefore = new Date(now - HOUR);
    cert.validity.notAfter = new Date(now + this.lifetimeMs);
    cert.setSubject(subject);
    cert.setIssuer(this.caCert ? this.caCert.subject.attributes : subject);
    cert.setExtensions(extensions as never[]);
    cert.sign(this.caKey, forge.md.sha256.create());
    return cert;
  }
}
