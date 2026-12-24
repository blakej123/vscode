// Sends a reminder to everyone on the list, then says how many went out.
// The log always says "Sent 0", although customers do get their emails.

export async function sendAll(people, send) {
  let sent = 0;
  people.forEach(async person => {
    const ok = await send(person);
    if (ok) sent += 1;
  });
  return `Sent ${sent}`;
}
