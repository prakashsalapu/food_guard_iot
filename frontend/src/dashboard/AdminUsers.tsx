import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { accountClient, apiError } from '../auth/api';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  Skeleton,
} from '../components/ui/foundation';
const resultSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      email: z.string(),
      role: z.string(),
      approval: z.string(),
      verified: z.boolean(),
    }),
  ),
  nextCursor: z.string().nullable(),
});
export function AdminUsers() {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const users = useQuery({
    queryKey: ['private', 'admin-users', cursor],
    queryFn: async () =>
      resultSchema.parse(
        (
          await accountClient.get('/admin/users', {
            params: { limit: 25, ...(cursor ? { cursor } : {}) },
          })
        ).data,
      ),
  });
  return (
    <>
      <PageHeader
        eyebrow="Administrator workspace"
        title="User management"
        description="View participant accounts and access status."
      />
      <Card>
        <div className="fg-card-heading">
          <div>
            <h2>Participant accounts</h2>
            <p>Account information from FoodGuard</p>
          </div>
          <Badge>Read only</Badge>
        </div>
        {users.isPending ? (
          <Skeleton label="Loading users" />
        ) : users.isError ? (
          <ErrorState
            message={apiError(users.error).message}
            retry={() => void users.refetch()}
          />
        ) : users.data.data.length === 0 ? (
          <EmptyState
            title="No accounts found"
            description="Accounts will appear here when available."
          />
        ) : (
          <>
            <DataTable
              headers={['Email', 'Role', 'Account', 'Email verified']}
            >
              {users.data.data.map((user) => (
                <tr key={user.id}>
                  <td>{user.email}</td>
                  <td>{user.role}</td>
                  <td>{user.approval === 'SUSPENDED' ? 'Suspended' : 'Active'}</td>
                  <td>{user.verified ? 'Verified' : 'Pending'}</td>
                </tr>
              ))}
            </DataTable>
            <Pagination>
              <Button
                variant="secondary"
                disabled={cursors.length === 1}
                onClick={() => setCursors(cursors.slice(0, -1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={!users.data.nextCursor}
                onClick={() => setCursors([...cursors, users.data.nextCursor])}
              >
                Next
              </Button>
            </Pagination>
          </>
        )}
      </Card>
    </>
  );
}
