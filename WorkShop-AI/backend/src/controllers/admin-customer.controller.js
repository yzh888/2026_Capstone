const adminCustomerService = require('../services/admin-customer.service');

async function listAdminCustomers(request, response) {
  const result = await adminCustomerService.listAdminCustomers(
    request.auth.userId,
    request.validated.query,
  );

  response.status(200).json(result);
}

async function getAdminCustomer(request, response) {
  const customer = await adminCustomerService.getAdminCustomer(
    request.auth.userId,
    request.validated.params.customerId,
  );

  response.status(200).json({ customer });
}

async function updateAdminCustomerStatus(request, response) {
  const customer = await adminCustomerService.updateAdminCustomerStatus(
    request.auth.userId,
    request.validated.params.customerId,
    request.validated.body,
  );

  response.status(200).json({ customer });
}

module.exports = {
  getAdminCustomer,
  listAdminCustomers,
  updateAdminCustomerStatus,
};