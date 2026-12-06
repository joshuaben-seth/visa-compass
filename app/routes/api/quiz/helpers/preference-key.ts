export async function preferenceKey(identity: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('welcome-quiz:' + identity),
  );
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}
