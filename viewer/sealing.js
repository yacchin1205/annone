// What the view and the device a human writes on do alike, so that the
// review tool between them passes pictures it cannot read: each makes a key
// pair, the two agree on keys from them, and a picture is sealed on one
// side and opened on the other. The primitives are those of opeco.link:
// ECDH on P-256, HKDF-SHA256, AES-256-GCM.
const encoder = new TextEncoder();

export function encoded(bytes) {
  let text = '';
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function decoded(text) {
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (ch) => ch.charCodeAt(0));
}

export const secret = (bytes) => encoded(crypto.getRandomValues(new Uint8Array(bytes)));

export const digest = async (text) => encoded(await crypto.subtle.digest('SHA-256', encoder.encode(text)));

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

export async function keyPair() {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  return { privateKey: pair.privateKey, publicKey: encoded(await crypto.subtle.exportKey('raw', pair.publicKey)) };
}

// The proof that a public key is of the one who read the view's code: the
// review tool, which passes the key on, does not know what it is made with.
export async function proof(auth, publicKey) {
  const key = await crypto.subtle.importKey('raw', decoded(auth), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return encoded(await crypto.subtle.sign('HMAC', key, decoded(publicKey)));
}

// The two ways a picture goes.
export const TO_DEVICE = 'device';
export const TO_VIEW = 'view';

// sealing gives what seals and opens the pictures of one pairing. A key
// is of one pairing and one way; what is sealed says which, so that
// nothing sealed for one is opened as another.
export async function sealing(privateKey, theirPublicKey, pairing) {
  const theirs = await crypto.subtle.importKey('raw', decoded(theirPublicKey), CURVE, false, []);
  const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, privateKey, 256), 'HKDF', false, ['deriveKey']);
  const keys = {};
  for (const way of [TO_DEVICE, TO_VIEW]) {
    keys[way] = await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode(pairing), info: encoder.encode(`annone review tool 1 ${way}`) },
      shared, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  }
  const bound = (way) => encoder.encode(`${pairing} ${way}`);
  return {
    // A sealed picture is the nonce it was sealed with, then the picture's
    // type and the picture, encrypted.
    async seal(way, picture) {
      const type = encoder.encode(picture.type);
      const plain = new Uint8Array(1 + type.length + picture.size);
      plain[0] = type.length;
      plain.set(type, 1);
      plain.set(new Uint8Array(await picture.arrayBuffer()), 1 + type.length);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bound(way) }, keys[way], plain));
      const out = new Uint8Array(iv.length + sealed.length);
      out.set(iv);
      out.set(sealed, iv.length);
      return out;
    },
    async open(way, sealed) {
      const bytes = new Uint8Array(sealed);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: bound(way) }, keys[way], bytes.subarray(12)));
      return new Blob([plain.subarray(1 + plain[0])], { type: new TextDecoder().decode(plain.subarray(1, 1 + plain[0])) });
    },
  };
}
