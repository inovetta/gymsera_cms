/** The toast after Add Member. 202 (`status: 'PENDING'`) means only an approval request exists. */
export function enrollToast(data: { status?: string; userCreated?: boolean }) {
  if (data.status === 'PENDING') {
    return { title: 'Sent for approval', description: 'The person becomes a member once it is approved and activated.' }
  }
  return {
    title: 'Member enrolled successfully',
    description: data.userCreated ? 'A new account was created for this member.' : 'Member added to this gym.',
  }
}
