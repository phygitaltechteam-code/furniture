# Testing

Local run (see backend/.env.example, frontend/.env.example, user/.env.example):

| Part | URL |
|---|---|
| Admin panel | http://localhost:5811 |
| Storefront | http://localhost:5810 |
| Backend API | http://localhost:5800/api/v1 |

Demo data: `cd backend && npx prisma migrate dev && npm run seed:demo`.
Demo logins use the password `Pass@123` (owner 9800000101, Pune manager 9800000110).
