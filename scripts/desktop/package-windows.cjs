const { X509Certificate } = require('node:crypto');

function readSigningCertificate(encoded) {
    if (!encoded) throw new Error('The Windows signing certificate is required in WIN_CERT_BASE64.');
    return new X509Certificate(Buffer.from(encoded, 'base64'));
}

function publisherFromCertificate(encoded) {
    const certificate = readSigningCertificate(encoded);
    const publisher = certificate.toLegacyObject().subject.CN;
    if (typeof publisher !== 'string' || !publisher) throw new Error('The Windows signing certificate must have a common name.');
    return publisher;
}

function validateSigningCertificate(encoded, now = Date.now()) {
    const certificate = readSigningCertificate(encoded);
    const validFrom = new Date(certificate.validFrom);
    const validUntil = new Date(certificate.validTo);
    if (now < validFrom.getTime()) {
        throw new Error(`The Windows signing certificate in WIN_CERT_BASE64 is not valid until ${validFrom.toISOString()}.`);
    }
    if (now > validUntil.getTime()) {
        throw new Error(`The Windows signing certificate in WIN_CERT_BASE64 expired on ${validUntil.toISOString()}. Configure the renewed certificate and its matching signing key.`);
    }
}

if (require.main === module) {
    try {
        validateSigningCertificate(process.env.WIN_CERT_BASE64);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { publisherFromCertificate, validateSigningCertificate };
