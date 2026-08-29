# Seeds

Run repeatable baseline seed data after migrations:

```powershell
npm run db:seed
```

`001_roles_and_categories.sql` upserts the approved customer/provider/admin roles and six initial service categories. It contains no real user data or credentials.
