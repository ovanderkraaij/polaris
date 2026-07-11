export function createBasicAuthHeader(username: string, password: string) {
    const credentials = btoa(`${username}:${password}`); // Encode credentials in base64
    return `Basic ${credentials}`;
}
