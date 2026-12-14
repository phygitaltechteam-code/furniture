import {Router} from 'express';
import hr from '../controllers/hr.controller';

/** Employee profile, pay, OT, payments, exit and retention. Mount before /employees/:id */
export const mountEmployeeHr = (router: Router) => {
    router.get('/employees/retention', hr.retention);
    router.get('/employees/:id/profile', hr.profile);
    router.patch('/employees/:id/pay-terms', hr.setTerms);
    router.post('/employees/:id/overtime', hr.addOvertime);
    router.delete('/employees/:id/overtime/:entryId', hr.removeOvertime);
    router.post('/employees/:id/payments', hr.addPayment);
    router.delete('/employees/:id/payments/:entryId', hr.removePayment);
    router.post('/employees/:id/exit', hr.setExit);
};

/** Account master of the branch, and the light list used by account pickers */
export const mountMoneyAccounts = (router: Router) => {
    router.get('/money-accounts/options', hr.accountOptions);
    router.route('/money-accounts').get(hr.listAccounts).post(hr.createAccount);
    router.route('/money-accounts/:id').patch(hr.updateAccount).delete(hr.removeAccount);
};

/** Category / subcategory figures (stock, aging, avg purchase / sale, profit). Mount before /categories/:id */
export const mountCategoryStats = (router: Router) => {
    router.get('/categories/stats', hr.categoryStats);
    router.get('/subcategories/stats', hr.subcategoryStats);
};
