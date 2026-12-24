// forEach doesn't wait for async functions, so the count was returned before any email had gone out.

export async function sendAll(people, send) {
  const results = await Promise.all(people.map(person => send(person)));
  return `Sent ${results.filter(Boolean).length}`;
}
