import EmployeeProfilePage from '@/pages/org/EmployeeProfilePage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute('/_app/company-admin/employees/$employeeId')({
  component: () => <EmployeeProfilePage panel="company-admin" />,
});
