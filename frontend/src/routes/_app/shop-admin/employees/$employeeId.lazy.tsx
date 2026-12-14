import EmployeeProfilePage from '@/pages/org/EmployeeProfilePage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute('/_app/shop-admin/employees/$employeeId')({
  component: () => <EmployeeProfilePage panel="shop-admin" />,
});
