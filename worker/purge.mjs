// Deletes the document copies that are past their 45 days. The database decides which ones.
// The files go first: if marking them fails, the next run simply repeats.
export async function purgeCopies(db, bucket) {
  const call = async (name, args) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  };
  const expired = await call('expired_copies');
  if (!expired.length) return 0;
  await bucket.delete(expired.map((copy) => copy.path));
  await call('copies_deleted', { ids: expired.map((copy) => copy.id) });
  return expired.length;
}
