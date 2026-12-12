import { useState, useEffect, useCallback } from 'react';
import {
  fetchAllUsers,
  updateUserByAdmin,
  verifyFarmer,
  toggleUserStatus,
  fetchDeliveryPersonnel,
  createDeliveryPersonnel,
  reviewDeliveryApplication,
  assignDeliveryToOrder,
  updateOrderStatusByAdmin,
  processOrderRefund,
  fetchAuditLogs,
  fetchOrders,
  fetchProducts,
  createProduct,
  updateProduct,
  updateProductApproval,
  deleteProduct,
  deleteUser,
  fetchAdminStats,
  fetchCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  fetchAdminReviews,
  deleteReviewByAdmin,
  fetchAllTickets,
  replyToTicket,
  downloadSalesReportCSV,
  resolveMediaUrl
} from '../api';
import {
  Users, Shield, CheckCircle, Clock, Package, Trash2, Download,
  Truck, Sprout, Search, Filter, PlusCircle, Loader2,
  Radio, FileText, Activity, BarChart3, Tags, Star, MessageSquare, Edit3, X
} from 'lucide-react';
import DeliveryMap from '../components/DeliveryMap';
import socket from '../socket';
import { useAuth } from '../context/AuthContext';

const PAGE_SIZE = 10;

const AdminDashboard = () => {
  const { userResult } = useAuth();
  const currentAdminId = userResult?._id;
  const [activeTab, setActiveTab] = useState('reports');
  const [loading, setLoading] = useState(true);
  const [bannerMsg, setBannerMsg] = useState({ type: '', text: '' });

  // Core datasets
  const [users, setUsers] = useState([]);
  const [deliveryAgents, setDeliveryAgents] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [stats, setStats] = useState(null);

  // Filters & Pagination
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [userPage, setUserPage] = useState(1);
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState('all');

  const [productSearch, setProductSearch] = useState('');
  const [productCatFilter, setProductCatFilter] = useState('all');
  const [productPage, setProductPage] = useState(1);

  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [orderPage, setOrderPage] = useState(1);

  const [ticketStatusFilter, setTicketStatusFilter] = useState('all');

  // Modals: Delivery Create
  const [showAddDeliveryModal, setShowAddDeliveryModal] = useState(false);
  const [deliveryForm, setDeliveryForm] = useState({
    name: '', email: '', phone: '', password: '',
    city: 'Erode', state: 'Tamil Nadu', vehicleType: 'Two-Wheeler', vehicleNumber: '', serviceZone: ''
  });
  const [submittingDelivery, setSubmittingDelivery] = useState(false);

  // Modals: Edit User / Farmer / Delivery
  const [editingUser, setEditingUser] = useState(null);
  const [editUserForm, setEditUserForm] = useState({});
  const [savingUser, setSavingUser] = useState(false);

  // Modals: Assign / Update Order
  const [selectedOrderForAssign, setSelectedOrderForAssign] = useState(null);
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [orderStatusDraft, setOrderStatusDraft] = useState('');
  const [paymentStatusDraft, setPaymentStatusDraft] = useState('');
  const [assigning, setAssigning] = useState(false);

  // Modals: Track Order & Proof
  const [viewingOrderTracking, setViewingOrderTracking] = useState(null);

  // Modals: Add/Edit Product
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [prodForm, setProdForm] = useState({
    name: '', category: 'Vegetables', price: '', quantity: '', unit: 'kg', description: '', location: '', image: ''
  });
  const [savingProd, setSavingProd] = useState(false);

  // Modals: Category Add/Edit
  const [categoryForm, setCategoryForm] = useState({ id: null, name: '', description: '' });
  const [savingCategory, setSavingCategory] = useState(false);

  // Modals: Ticket Reply
  const [replyModalTicket, setReplyModalTicket] = useState(null);
  const [ticketReplyForm, setTicketReplyForm] = useState({ status: 'In Progress', adminReply: '' });
  const [savingTicket, setSavingTicket] = useState(false);

  const notify = (type, text) => {
    setBannerMsg({ type, text });
    if (text) setTimeout(() => setBannerMsg({ type: '', text: '' }), 5000);
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [
        usersRes, ordersRes, productsRes, deliveryRes, statsRes,
        catsRes, reviewsRes, ticketsRes, auditRes
      ] = await Promise.all([
        fetchAllUsers().catch(() => ({ data: [] })),
        fetchOrders().catch(() => ({ data: [] })),
        fetchProducts({ limit: 500, includeUnapproved: true }).catch(() => ({ data: [] })),
        fetchDeliveryPersonnel().catch(() => ({ data: [] })),
        fetchAdminStats().catch(() => ({ data: null })),
        fetchCategories({ includeInactive: true }).catch(() => ({ data: [] })),
        fetchAdminReviews().catch(() => ({ data: [] })),
        fetchAllTickets().catch(() => ({ data: [] })),
        fetchAuditLogs().catch(() => ({ data: [] }))
      ]);

      const allUsers = Array.isArray(usersRes.data) ? usersRes.data : [];
      setUsers(allUsers);
      setDeliveryAgents(Array.isArray(deliveryRes.data) ? deliveryRes.data : allUsers.filter((u) => u.role === 'delivery'));
      setOrders(Array.isArray(ordersRes.data) ? ordersRes.data : []);
      const rawProds = productsRes.data;
      setProducts(Array.isArray(rawProds) ? rawProds : rawProds?.products || []);
      setStats(statsRes.data || null);
      setCategories(Array.isArray(catsRes.data) ? catsRes.data : []);
      setReviews(Array.isArray(reviewsRes.data) ? reviewsRes.data : []);
      setTickets(Array.isArray(ticketsRes.data) ? ticketsRes.data : []);
      setAuditLogs(Array.isArray(auditRes.data) ? auditRes.data : []);
    } catch {
      notify('error', 'Failed to refresh admin portal data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initTimer = setTimeout(loadData, 0);
    const handleRefresh = () => loadData();
    socket.on('admin_stats_updated', handleRefresh);
    socket.on('order_placed', handleRefresh);
    socket.on('farmer_verified', handleRefresh);
    socket.on('user_deleted', handleRefresh);
    return () => {
      clearTimeout(initTimer);
      socket.off('admin_stats_updated', handleRefresh);
      socket.off('order_placed', handleRefresh);
      socket.off('farmer_verified', handleRefresh);
      socket.off('user_deleted', handleRefresh);
    };
  }, [loadData]);

  // Actions
  const handleVerifyFarmer = async (id) => {
    try {
      await verifyFarmer(id);
      notify('success', 'Farmer verification status updated.');
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Verification failed.');
    }
  };

  const handleToggleStatus = async (id, currentStatus) => {
    const nextStatus = currentStatus === 'Suspended' ? 'Active' : 'Suspended';
    if (!window.confirm(`Mark account as ${nextStatus}?`)) return;
    try {
      await toggleUserStatus(id, nextStatus);
      notify('success', `Account set to ${nextStatus}.`);
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to update status.');
    }
  };

  const openEditUser = (u) => {
    setEditingUser(u);
    setEditUserForm({
      name: u.name || '',
      phone: u.phone || '',
      address: u.address || '',
      farmName: u.farmName || '',
      district: u.location?.district || '',
      state: u.location?.state || '',
      vehicleType: u.deliveryDetails?.vehicleType || 'Two-Wheeler',
      vehicleNumber: u.deliveryDetails?.vehicleNumber || '',
      serviceZone: u.deliveryDetails?.serviceZone || '',
      accountStatus: u.accountStatus || 'Active'
    });
  };

  const handleSaveUserEdit = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    try {
      await updateUserByAdmin(editingUser._id, editUserForm);
      setEditingUser(null);
      notify('success', 'User profile updated.');
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to update user.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleDeleteUser = async (id, name) => {
    if (!window.confirm(`Permanently delete user "${name}"?`)) return;
    try {
      await deleteUser(id);
      notify('success', `Deleted user "${name}".`);
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to delete user.');
    }
  };

  const handleProductApproval = async (id, approvalStatus) => {
    let rejectionReason = '';
    if (approvalStatus === 'Rejected') {
      const r = window.prompt('Reason for rejecting product:', 'Insufficient quality details');
      if (r === null) return;
      rejectionReason = r;
    }
    try {
      await updateProductApproval(id, { approvalStatus, rejectionReason });
      notify('success', `Product marked as ${approvalStatus}.`);
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to update product approval.');
    }
  };

  const openProductModal = (prod = null) => {
    setEditingProduct(prod);
    setProdForm(
      prod
        ? {
            name: prod.name || '',
            category: prod.category || categories[0]?.name || 'Vegetables',
            price: prod.price ?? '',
            quantity: prod.quantity ?? '',
            unit: prod.unit || 'kg',
            description: prod.description || '',
            location: prod.location || '',
            image: prod.image || ''
          }
        : {
            name: '',
            category: categories[0]?.name || 'Vegetables',
            price: '',
            quantity: '',
            unit: 'kg',
            description: '',
            location: '',
            image: ''
          }
    );
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSavingProd(true);
    try {
      if (editingProduct) {
        await updateProduct(editingProduct._id, prodForm);
        notify('success', 'Product updated.');
      } else {
        await createProduct({ ...prodForm, assignToSelf: true });
        notify('success', 'Product added to catalog.');
      }
      setProductModalOpen(false);
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to save product.');
    } finally {
      setSavingProd(false);
    }
  };

  const handleDeleteProduct = async (id, name) => {
    if (!window.confirm(`Remove product "${name}"?`)) return;
    try {
      await deleteProduct(id);
      notify('success', `Removed "${name}".`);
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Delete failed.');
    }
  };

  const handleCreateDeliveryPartner = async (e) => {
    e.preventDefault();
    setSubmittingDelivery(true);
    try {
      await createDeliveryPersonnel(deliveryForm);
      setShowAddDeliveryModal(false);
      setDeliveryForm({ name: '', email: '', phone: '', password: '', city: 'Erode', state: 'Tamil Nadu', vehicleType: 'Two-Wheeler', vehicleNumber: '', serviceZone: '' });
      notify('success', 'Delivery partner created.');
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to create delivery account.');
    } finally {
      setSubmittingDelivery(false);
    }
  };

  const handleReviewDelivery = async (agent, action) => {
    let reason = '';
    if (action === 'reject') {
      const promptReason = window.prompt(`Reason for declining ${agent.name}'s delivery partner application:`, 'Incomplete details');
      if (promptReason === null) return;
      reason = promptReason;
    }
    try {
      const { data } = await reviewDeliveryApplication(agent._id, { action, reason });
      notify('success', data?.message || `Delivery partner ${action === 'approve' ? 'approved' : 'declined'}.`);
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to update delivery partner application.');
    }
  };

  const handleAssignOrUpdateOrder = async (e) => {
    e.preventDefault();
    if (!selectedOrderForAssign) return;
    setAssigning(true);
    try {
      if (selectedAgentId && selectedAgentId !== (selectedOrderForAssign.deliveryPerson?._id || selectedOrderForAssign.deliveryPerson)) {
        await assignDeliveryToOrder({ orderId: selectedOrderForAssign._id, deliveryPersonId: selectedAgentId });
      }
      const statusChanged = orderStatusDraft && orderStatusDraft !== selectedOrderForAssign.deliveryStatus;
      const paymentChanged = paymentStatusDraft && paymentStatusDraft !== selectedOrderForAssign.paymentStatus;
      if (statusChanged || paymentChanged) {
        await updateOrderStatusByAdmin(selectedOrderForAssign._id, {
          ...(statusChanged ? { deliveryStatus: orderStatusDraft } : {}),
          ...(paymentChanged ? { paymentStatus: paymentStatusDraft } : {})
        });
      }
      setSelectedOrderForAssign(null);
      notify('success', 'Order updated successfully.');
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Order update failed.');
    } finally {
      setAssigning(false);
    }
  };

  const handleProcessRefund = async (ord) => {
    if (!window.confirm(`Process refund of ₹${ord.totalAmount} for order #${ord._id.slice(-8).toUpperCase()}?`)) return;
    try {
      await processOrderRefund(ord._id, {
        reason: ord.cancellationReason || ord.returnReason || 'Refund processed by administrator'
      });
      notify('success', `Refund processed for order #${ord._id.slice(-8).toUpperCase()}.`);
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to process refund.');
    }
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!categoryForm.name.trim()) return;
    setSavingCategory(true);
    try {
      if (categoryForm.id) {
        await updateCategory(categoryForm.id, { name: categoryForm.name.trim(), description: categoryForm.description.trim() });
        notify('success', 'Category updated.');
      } else {
        await createCategory({ name: categoryForm.name.trim(), description: categoryForm.description.trim() });
        notify('success', 'Category created.');
      }
      setCategoryForm({ id: null, name: '', description: '' });
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to save category.');
    } finally {
      setSavingCategory(false);
    }
  };

  const handleDeleteCategory = async (id, name) => {
    if (!window.confirm(`Delete category "${name}"?`)) return;
    try {
      await deleteCategory(id);
      notify('success', 'Category deleted.');
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to delete category.');
    }
  };

  const handleDeleteReview = async (productId, reviewId) => {
    if (!window.confirm('Delete this review?')) return;
    try {
      await deleteReviewByAdmin(productId, reviewId);
      notify('success', 'Review removed.');
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to remove review.');
    }
  };

  const handleTicketReplySubmit = async (e) => {
    e.preventDefault();
    if (!replyModalTicket) return;
    setSavingTicket(true);
    try {
      await replyToTicket(replyModalTicket._id, ticketReplyForm);
      setReplyModalTicket(null);
      notify('success', 'Support ticket updated.');
      loadData();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Failed to update ticket.');
    } finally {
      setSavingTicket(false);
    }
  };

  const handleDownloadCSV = async () => {
    try {
      const response = await downloadSalesReportCSV();
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'text/csv' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `FarmConnect_Platform_Report_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify('error', err.response?.data?.message || 'CSV export failed.');
    }
  };

  const farmers = users.filter((u) => u.role === 'farmer');

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    const matchesSearch = !q || u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q) || u.phone?.includes(q);
    const matchesRole = userRoleFilter === 'all' || (userRoleFilter === 'customer' ? ['customer', 'buyer'].includes(u.role) : u.role === userRoleFilter);
    return matchesSearch && matchesRole;
  });
  const pagedUsers = filteredUsers.slice((userPage - 1) * PAGE_SIZE, userPage * PAGE_SIZE);
  const userTotalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));

  const filteredProducts = products.filter((p) => {
    const q = productSearch.trim().toLowerCase();
    const matchSearch = !q || p.name?.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q);
    const matchCat = productCatFilter === 'all' || p.category === productCatFilter;
    return matchSearch && matchCat;
  });
  const pagedProducts = filteredProducts.slice((productPage - 1) * PAGE_SIZE, productPage * PAGE_SIZE);
  const productTotalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));

  const filteredOrders = orders.filter((o) => {
    const q = orderSearch.trim().toLowerCase();
    const matchSearch = !q || o._id?.toLowerCase().includes(q) || o.customer?.name?.toLowerCase().includes(q) || o.shippingAddress?.recipientName?.toLowerCase().includes(q);
    const matchStatus = orderStatusFilter === 'all' || o.deliveryStatus?.toLowerCase() === orderStatusFilter.toLowerCase();
    return matchSearch && matchStatus;
  });
  const pagedOrders = filteredOrders.slice((orderPage - 1) * PAGE_SIZE, orderPage * PAGE_SIZE);
  const orderTotalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));

  const activeDeliveriesList = orders.filter((o) => ['Pickup Pending', 'Picked Up', 'Out for Delivery'].includes(o.deliveryStatus));
  const pendingDeliveryAgents = deliveryAgents.filter((a) => a.accountStatus === 'Pending');
  const filteredDeliveryAgents = deliveryAgents.filter(
    (a) => deliveryStatusFilter === 'all' || (a.accountStatus || 'Active') === deliveryStatusFilter
  );
  const filteredTickets = tickets.filter((tk) => ticketStatusFilter === 'all' || tk.status === ticketStatusFilter);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-gray-950 p-4 md:p-8 space-y-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-gray-900 p-6 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-sm">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-2 bg-red-100 dark:bg-red-950 text-red-600 dark:text-red-400 rounded-xl"><Shield size={22} /></span>
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">Platform Administration</h1>
            </div>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">Live MongoDB metrics, governance, moderation, and dispatch control.</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleDownloadCSV} className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer">
              <Download size={14} /> Export Sales CSV
            </button>
            <button onClick={loadData} className="px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-xl font-bold text-xs cursor-pointer">
              Refresh
            </button>
          </div>
        </div>

        {/* Stat Cards — strictly from MongoDB */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-3">
          {[
            { label: 'Total Users', value: stats?.totalUsers ?? users.length },
            { label: 'Customers', value: stats?.totalCustomers ?? users.filter((u) => ['customer', 'buyer'].includes(u.role)).length },
            { label: 'Farmers', value: stats?.totalFarmers ?? farmers.length },
            { label: 'Delivery Boys', value: stats?.totalDeliveryPersonnel ?? deliveryAgents.length },
            { label: 'Products', value: stats?.totalProducts ?? products.length },
            { label: 'Total Orders', value: stats?.totalOrders ?? orders.length },
            { label: 'Open Tickets', value: stats?.openTickets ?? tickets.filter((t) => ['Open', 'In Progress'].includes(t.status)).length },
            { label: 'Gross Revenue', value: `₹${stats?.totalRevenue ?? 0}` },
            { label: 'Collected Paid', value: `₹${stats?.collectedRevenue ?? 0}` }
          ].map((s, idx) => (
            <div key={idx} className="bg-white dark:bg-gray-900 p-3.5 rounded-2xl border border-gray-200 dark:border-gray-800">
              <span className="text-[10px] font-black uppercase text-gray-400 block truncate">{s.label}</span>
              <span className="text-xl font-black text-gray-900 dark:text-white mt-1 block">{s.value}</span>
            </div>
          ))}
        </div>

        {bannerMsg.text && (
          <div className={`p-3.5 rounded-2xl text-xs font-bold flex items-center justify-between ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200'
              : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200'
          }`}>
            <span>{bannerMsg.text}</span>
            <button onClick={() => setBannerMsg({ type: '', text: '' })} aria-label="Dismiss notification"><X size={15} /></button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 p-1.5 bg-gray-200/70 dark:bg-gray-900 rounded-2xl">
          {[
            { id: 'reports', label: 'Analytics', icon: BarChart3 },
            { id: 'users', label: `Users (${users.length})`, icon: Users },
            { id: 'farmers', label: `Farmers (${farmers.length})`, icon: Sprout },
            { id: 'delivery', label: `Delivery (${deliveryAgents.length})${pendingDeliveryAgents.length > 0 ? ` • ${pendingDeliveryAgents.length} Pending` : ''}`, icon: Truck },
            { id: 'products', label: `Products (${products.length})`, icon: Package },
            { id: 'categories', label: `Categories (${categories.length})`, icon: Tags },
            { id: 'orders', label: `Orders (${orders.length})`, icon: FileText },
            { id: 'reviews', label: `Reviews (${reviews.length})`, icon: Star },
            { id: 'tickets', label: `Support (${tickets.length})`, icon: MessageSquare },
            { id: 'tracking', label: `Tracking (${activeDeliveriesList.length})`, icon: Radio },
            { id: 'audit', label: `Audit (${auditLogs.length})`, icon: Activity }
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-24 text-center space-y-3">
            <Loader2 className="animate-spin text-primary mx-auto" size={36} />
            <p className="text-sm text-gray-400">Loading administrative data...</p>
          </div>
        ) : (
          <>
            {/* REPORTS / ANALYTICS */}
            {activeTab === 'reports' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-gray-900 p-6 rounded-3xl border border-gray-200 dark:border-gray-800 space-y-4">
                  <h3 className="font-black text-base text-gray-900 dark:text-white">Order Lifecycle Summary</h3>
                  <div className="grid grid-cols-3 gap-3 text-center text-xs">
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-2xl">
                      <span className="block text-amber-600 font-bold">Pending / Active</span>
                      <span className="text-xl font-black text-gray-900 dark:text-white">{stats?.pendingOrders ?? 0}</span>
                    </div>
                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-2xl">
                      <span className="block text-emerald-600 font-bold">Delivered</span>
                      <span className="text-xl font-black text-gray-900 dark:text-white">{stats?.deliveredOrders ?? 0}</span>
                    </div>
                    <div className="p-3 bg-red-50 dark:bg-red-950/40 rounded-2xl">
                      <span className="block text-red-600 font-bold">Cancelled</span>
                      <span className="text-xl font-black text-gray-900 dark:text-white">{stats?.cancelledOrders ?? 0}</span>
                    </div>
                  </div>
                  <h4 className="font-bold text-xs uppercase text-gray-400 pt-2">Monthly Sales</h4>
                  {(stats?.monthlySales || []).length === 0 ? (
                    <p className="text-xs text-gray-400">No monthly order data yet.</p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {stats.monthlySales.map((m) => (
                        <div key={m.month} className="flex justify-between items-center p-2.5 bg-gray-50 dark:bg-gray-800 rounded-xl">
                          <span className="font-bold">{m.month} ({m.count} orders)</span>
                          <span className="font-black text-emerald-600 dark:text-emerald-400">₹{m.sales}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white dark:bg-gray-900 p-6 rounded-3xl border border-gray-200 dark:border-gray-800 space-y-4">
                  <h3 className="font-black text-base text-gray-900 dark:text-white">Top Selling Products</h3>
                  {(stats?.topProducts || []).length === 0 ? (
                    <p className="text-xs text-gray-400">No product sales recorded yet.</p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {stats.topProducts.map((tp, idx) => (
                        <div key={idx} className="flex justify-between items-center p-2.5 bg-gray-50 dark:bg-gray-800 rounded-xl">
                          <div>
                            <span className="font-bold text-gray-900 dark:text-white block">{tp.name}</span>
                            <span className="text-gray-400">{tp.category} · {tp.totalQuantity} sold</span>
                          </div>
                          <span className="font-black text-primary dark:text-emerald-400">₹{tp.totalRevenue}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <h4 className="font-bold text-xs uppercase text-gray-400 pt-2">Inventory By Category</h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {(stats?.categoryBreakdown || []).map((cb, idx) => (
                      <div key={idx} className="p-2.5 bg-gray-50 dark:bg-gray-800 rounded-xl flex justify-between">
                        <span className="font-semibold truncate">{cb.category}</span>
                        <span className="font-black text-emerald-600">{cb.productCount}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* USER MANAGEMENT */}
            {activeTab === 'users' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4 shadow-sm">
                <div className="flex flex-col sm:flex-row justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-3.5 top-3 text-gray-400" size={16} />
                    <input
                      type="text"
                      placeholder="Search users by name, email, phone..."
                      value={userSearch}
                      onChange={(e) => { setUserSearch(e.target.value); setUserPage(1); }}
                      className="w-full pl-10 pr-4 py-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Filter size={14} className="text-gray-400" />
                    <select
                      value={userRoleFilter}
                      onChange={(e) => { setUserRoleFilter(e.target.value); setUserPage(1); }}
                      className="px-3 py-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 outline-none"
                    >
                      <option value="all">All Roles</option>
                      <option value="customer">Customers</option>
                      <option value="farmer">Farmers</option>
                      <option value="delivery">Delivery Partners</option>
                      <option value="admin">Admins</option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 dark:bg-gray-800 text-gray-400 font-bold uppercase">
                      <tr>
                        <th className="p-3">User</th>
                        <th className="p-3">Contact</th>
                        <th className="p-3">Role</th>
                        <th className="p-3">Verified</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {pagedUsers.map((u) => (
                        <tr key={u._id}>
                          <td className="p-3">
                            <span className="font-bold text-gray-900 dark:text-white block">{u.name}</span>
                            <span className="text-[11px] text-gray-400">{new Date(u.createdAt).toLocaleDateString()}</span>
                          </td>
                          <td className="p-3">
                            <span className="block">{u.email}</span>
                            <span className="text-[11px] text-gray-400">{u.phone}</span>
                          </td>
                          <td className="p-3 uppercase font-bold">{u.role}</td>
                          <td className="p-3">
                            {u.isVerified ? <span className="text-emerald-600 font-bold flex items-center gap-1"><CheckCircle size={12} /> Yes</span> : <span className="text-amber-600 font-bold flex items-center gap-1"><Clock size={12} /> No</span>}
                          </td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              u.accountStatus === 'Suspended'
                                ? 'bg-red-100 text-red-700'
                                : u.accountStatus === 'Pending'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-green-100 text-green-700'
                            }`}>
                              {u.accountStatus || 'Active'}
                            </span>
                          </td>
                          <td className="p-3 text-right space-x-1.5">
                            <button onClick={() => openEditUser(u)} className="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950 rounded-lg cursor-pointer" title="Edit User" aria-label={`Edit ${u.name}`}><Edit3 size={14} /></button>
                            {currentAdminId && u._id === currentAdminId ? (
                              <span className="px-2 py-0.5 text-[10px] font-bold rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                Current Admin
                              </span>
                            ) : (
                              <>
                                <button onClick={() => handleToggleStatus(u._id, u.accountStatus)} className="px-2.5 py-1 text-[11px] font-bold border rounded-lg cursor-pointer">
                                  {u.accountStatus === 'Suspended' ? 'Unblock' : 'Block'}
                                </button>
                                <button onClick={() => handleDeleteUser(u._id, u.name)} className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer" title="Delete User" aria-label={`Delete ${u.name}`}><Trash2 size={14} /></button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {userTotalPages > 1 && (
                  <div className="flex justify-end gap-2 text-xs">
                    <button disabled={userPage <= 1} onClick={() => setUserPage((p) => p - 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 cursor-pointer">Prev</button>
                    <span className="py-1 font-bold">Page {userPage}/{userTotalPages}</span>
                    <button disabled={userPage >= userTotalPages} onClick={() => setUserPage((p) => p + 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 cursor-pointer">Next</button>
                  </div>
                )}
              </div>
            )}

            {/* FARMERS */}
            {activeTab === 'farmers' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <h3 className="font-bold text-base text-gray-900 dark:text-white">Registered Farmers ({farmers.length})</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {farmers.map((farmer) => (
                    <div key={farmer._id} className="p-4 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-gray-900 dark:text-white">{farmer.name}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${farmer.isVerified ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                          {farmer.isVerified ? 'Verified' : 'Pending'}
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 space-y-1">
                        <p><strong>Farm:</strong> {farmer.farmName || 'N/A'}</p>
                        <p><strong>Email:</strong> {farmer.email}</p>
                        <p><strong>Phone:</strong> {farmer.phone}</p>
                        <p><strong>Location:</strong> {farmer.location?.district}, {farmer.location?.state}</p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleVerifyFarmer(farmer._id)}
                          className={`flex-1 py-2 rounded-xl text-xs font-bold cursor-pointer ${farmer.isVerified ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-emerald-600 text-white'}`}
                        >
                          {farmer.isVerified ? 'Revoke Verification' : 'Verify Farmer'}
                        </button>
                        <button onClick={() => openEditUser(farmer)} className="px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer">Edit</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* DELIVERY FLEET */}
            {activeTab === 'delivery' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">Delivery Personnel</h3>
                    <p className="text-xs text-gray-400">Review self-registered applications, create, edit, or suspend delivery drivers.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex p-1 bg-gray-100 dark:bg-gray-800 rounded-xl text-[11px] font-bold">
                      {[
                        { id: 'all', label: `All (${deliveryAgents.length})` },
                        { id: 'Pending', label: `Pending (${pendingDeliveryAgents.length})` },
                        { id: 'Active', label: `Active (${deliveryAgents.filter((a) => (a.accountStatus || 'Active') === 'Active').length})` },
                        { id: 'Suspended', label: `Declined/Suspended (${deliveryAgents.filter((a) => a.accountStatus === 'Suspended').length})` }
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setDeliveryStatusFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                            deliveryStatusFilter === tab.id
                              ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                              : 'text-gray-500 dark:text-gray-400'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    <button onClick={() => setShowAddDeliveryModal(true)} className="bg-primary text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                      <PlusCircle size={14} /> Add Delivery Boy
                    </button>
                  </div>
                </div>

                {pendingDeliveryAgents.length > 0 && deliveryStatusFilter !== 'Pending' && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <Clock size={15} /> {pendingDeliveryAgents.length} Delivery Partner application(s) waiting for Admin review
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeliveryStatusFilter('Pending')}
                      className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold cursor-pointer hover:bg-amber-700"
                    >
                      Review Pending Applications
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredDeliveryAgents.map((agent) => {
                    const isPending = agent.accountStatus === 'Pending';
                    return (
                      <div
                        key={agent._id}
                        className={`p-4 rounded-2xl border space-y-3 text-xs ${
                          isPending
                            ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/10'
                            : 'border-gray-200 dark:border-gray-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="font-bold text-sm text-gray-900 dark:text-white">{agent.name}</h4>
                            <span className="text-gray-400">{agent.phone}</span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              agent.accountStatus === 'Suspended'
                                ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                : isPending
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300'
                            }`}
                          >
                            {isPending ? 'Pending Approval' : agent.accountStatus || 'Active'}
                          </span>
                        </div>
                        <p><strong>Email:</strong> {agent.email} {agent.isVerified ? '✓ OTP' : '(Unverified)'}</p>
                        {agent.address && <p><strong>Address:</strong> {agent.address}</p>}
                        <p><strong>Vehicle:</strong> {agent.deliveryDetails?.vehicleType || 'Two-Wheeler'} {agent.deliveryDetails?.vehicleNumber ? `(${agent.deliveryDetails.vehicleNumber})` : ''}</p>
                        <p><strong>Zone:</strong> {agent.deliveryDetails?.serviceZone || agent.location?.district || 'Regional'}</p>
                        {agent.deliveryDetails?.rejectionReason && agent.accountStatus === 'Suspended' && (
                          <p className="text-red-600 dark:text-red-400"><strong>Note:</strong> {agent.deliveryDetails.rejectionReason}</p>
                        )}
                        <div className="flex justify-between pt-2 border-t border-gray-100 dark:border-gray-800">
                          <span>Active: <strong>{agent.activeDeliveries || 0}</strong></span>
                          <span>Completed: <strong>{agent.completedDeliveries || 0}</strong></span>
                        </div>
                        {isPending ? (
                          <div className="flex gap-2">
                            <button
                              onClick={() => handleReviewDelivery(agent, 'approve')}
                              className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleReviewDelivery(agent, 'reject')}
                              className="flex-1 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold cursor-pointer"
                            >
                              Reject
                            </button>
                            <button onClick={() => handleDeleteUser(agent._id, agent.name)} className="p-1.5 text-red-500 cursor-pointer" aria-label={`Delete ${agent.name}`}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ) : (
                          <div className="flex gap-2">
                            <button onClick={() => openEditUser(agent)} className="flex-1 py-1.5 rounded-lg border font-bold cursor-pointer">Edit</button>
                            <button onClick={() => handleToggleStatus(agent._id, agent.accountStatus)} className="flex-1 py-1.5 rounded-lg border font-bold cursor-pointer">
                              {agent.accountStatus === 'Suspended' ? 'Activate' : 'Suspend'}
                            </button>
                            <button onClick={() => handleDeleteUser(agent._id, agent.name)} className="p-1.5 text-red-500 cursor-pointer" aria-label={`Delete ${agent.name}`}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {filteredDeliveryAgents.length === 0 && (
                    <div className="col-span-full py-8 text-center text-gray-400">
                      No delivery partners match the selected filter.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* PRODUCTS */}
            {activeTab === 'products' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div className="flex flex-wrap gap-2 flex-1">
                    <input
                      type="text"
                      placeholder="Search product catalog..."
                      value={productSearch}
                      onChange={(e) => { setProductSearch(e.target.value); setProductPage(1); }}
                      className="px-3.5 py-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 outline-none"
                    />
                    <select
                      value={productCatFilter}
                      onChange={(e) => { setProductCatFilter(e.target.value); setProductPage(1); }}
                      className="px-3 py-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 outline-none"
                    >
                      <option value="all">All Categories</option>
                      {categories.map((c) => <option key={c._id || c.name} value={c.name}>{c.name}</option>)}
                    </select>
                  </div>
                  <button onClick={() => openProductModal(null)} className="bg-primary text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <PlusCircle size={14} /> Add Product
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 dark:bg-gray-800 text-gray-400 font-bold uppercase">
                      <tr>
                        <th className="p-3">Product</th>
                        <th className="p-3">Category</th>
                        <th className="p-3">Price</th>
                        <th className="p-3">Stock</th>
                        <th className="p-3">Approval</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {pagedProducts.map((p) => (
                        <tr key={p._id}>
                          <td className="p-3 flex items-center gap-2.5">
                            <img src={resolveMediaUrl(p.image) || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=100&fit=crop'} alt={p.name} className="w-9 h-9 rounded-lg object-cover bg-gray-50" />
                            <span className="font-bold text-gray-900 dark:text-white">{p.name}</span>
                          </td>
                          <td className="p-3">{p.category}</td>
                          <td className="p-3 font-bold text-primary dark:text-emerald-400">₹{p.price} / {p.unit}</td>
                          <td className="p-3 font-bold">{p.quantity}</td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              p.approvalStatus === 'Rejected' ? 'bg-red-100 text-red-700' : p.approvalStatus === 'Pending' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                            }`}>
                              {p.approvalStatus || 'Approved'}
                            </span>
                          </td>
                          <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                            {p.approvalStatus !== 'Approved' && (
                              <button onClick={() => handleProductApproval(p._id, 'Approved')} className="px-2 py-1 bg-emerald-600 text-white rounded text-[11px] font-bold cursor-pointer">Approve</button>
                            )}
                            {p.approvalStatus !== 'Rejected' && (
                              <button onClick={() => handleProductApproval(p._id, 'Rejected')} className="px-2 py-1 bg-amber-100 text-amber-800 rounded text-[11px] font-bold cursor-pointer">Reject</button>
                            )}
                            <button onClick={() => openProductModal(p)} className="p-1 text-blue-600 cursor-pointer"><Edit3 size={14} /></button>
                            <button onClick={() => handleDeleteProduct(p._id, p.name)} className="p-1 text-red-500 cursor-pointer"><Trash2 size={14} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {productTotalPages > 1 && (
                  <div className="flex justify-end gap-2 text-xs">
                    <button disabled={productPage <= 1} onClick={() => setProductPage((p) => p - 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 cursor-pointer">Prev</button>
                    <span className="py-1 font-bold">Page {productPage}/{productTotalPages}</span>
                    <button disabled={productPage >= productTotalPages} onClick={() => setProductPage((p) => p + 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 cursor-pointer">Next</button>
                  </div>
                )}
              </div>
            )}

            {/* CATEGORIES */}
            {activeTab === 'categories' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form onSubmit={handleSaveCategory} className="lg:col-span-4 bg-white dark:bg-gray-900 p-6 rounded-3xl border border-gray-200 dark:border-gray-800 space-y-4 h-fit">
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">{categoryForm.id ? 'Edit Category' : 'Add Category'}</h3>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Category Name *</label>
                    <input
                      type="text"
                      required
                      value={categoryForm.name}
                      onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                      placeholder="e.g. Organic Pulses"
                      className="input-field text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Description</label>
                    <textarea
                      rows={2}
                      value={categoryForm.description}
                      onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                      className="input-field text-xs"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button type="submit" disabled={savingCategory} className="btn-primary flex-1 py-2 text-xs">
                      {savingCategory ? 'Saving...' : categoryForm.id ? 'Update Category' : 'Create Category'}
                    </button>
                    {categoryForm.id && (
                      <button type="button" onClick={() => setCategoryForm({ id: null, name: '', description: '' })} className="px-3 py-2 border rounded-xl text-xs">Cancel</button>
                    )}
                  </div>
                </form>

                <div className="lg:col-span-8 bg-white dark:bg-gray-900 p-6 rounded-3xl border border-gray-200 dark:border-gray-800 space-y-3">
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">Managed Categories ({categories.length})</h3>
                  <div className="divide-y divide-gray-100 dark:divide-gray-800 text-xs">
                    {categories.map((cat) => (
                      <div key={cat._id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-bold text-sm text-gray-900 dark:text-white block">{cat.name}</span>
                          <span className="text-gray-400">{cat.description}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={() => setCategoryForm({ id: cat._id, name: cat.name, description: cat.description || '' })} className="p-1.5 text-blue-600 cursor-pointer" title="Edit Category" aria-label={`Edit category ${cat.name}`}><Edit3 size={14} /></button>
                          <button onClick={() => handleDeleteCategory(cat._id, cat.name)} className="p-1.5 text-red-500 cursor-pointer" title="Delete Category" aria-label={`Delete category ${cat.name}`}><Trash2 size={14} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ORDERS */}
            {activeTab === 'orders' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <input
                    type="text"
                    placeholder="Search Order ID or customer..."
                    value={orderSearch}
                    onChange={(e) => { setOrderSearch(e.target.value); setOrderPage(1); }}
                    className="px-3.5 py-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 outline-none"
                  />
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => { setOrderStatusFilter(e.target.value); setOrderPage(1); }}
                    className="p-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700"
                  >
                    <option value="all">All Statuses</option>
                    {['Pending', 'Confirmed', 'Farmer Preparing', 'Pickup Pending', 'Picked Up', 'Out for Delivery', 'Delivered', 'Cancelled', 'Returned'].map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 dark:bg-gray-800 text-gray-400 font-bold uppercase">
                      <tr>
                        <th className="p-3">Order</th>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Total</th>
                        <th className="p-3">Payment</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Driver</th>
                        <th className="p-3 text-right">Manage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {pagedOrders.map((ord) => (
                        <tr key={ord._id}>
                          <td className="p-3 font-mono font-bold">#{ord._id.slice(-8).toUpperCase()}</td>
                          <td className="p-3">
                            <span className="font-bold block">{ord.shippingAddress?.recipientName || ord.customer?.name}</span>
                            <span className="text-gray-400 text-[11px]">{ord.shippingAddress?.city} - {ord.shippingAddress?.pincode}</span>
                          </td>
                          <td className="p-3 font-black text-primary dark:text-emerald-400">₹{ord.totalAmount}</td>
                          <td className="p-3">
                            <span className="font-bold block">{ord.paymentMethod || 'COD'}</span>
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              ord.paymentStatus === 'Completed'
                                ? 'bg-green-100 text-green-800'
                                : ord.paymentStatus === 'Refunded'
                                  ? 'bg-sky-100 text-sky-800'
                                  : ord.paymentStatus === 'Failed'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-amber-100 text-amber-800'
                            }`}>
                              {ord.paymentStatus || 'Pending'}
                            </span>
                            {ord.razorpayPaymentId && (
                              <span className="block text-[10px] font-mono text-gray-400 truncate max-w-[120px]">{ord.razorpayPaymentId}</span>
                            )}
                            {ord.refundDetails?.refundId && (
                              <span className="block text-[10px] font-mono text-sky-600 truncate max-w-[120px]">Rfnd: {ord.refundDetails.refundId}</span>
                            )}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">{ord.deliveryStatus}</span>
                          </td>
                          <td className="p-3">{ord.deliveryPerson?.name || <span className="text-amber-500 italic">Unassigned</span>}</td>
                          <td className="p-3 text-right space-x-1.5">
                            {ord.paymentMethod === 'Online' &&
                              ['Completed', 'Refund Pending'].includes(ord.paymentStatus) &&
                              ['Cancelled', 'Returned'].includes(ord.deliveryStatus) && (
                                <button
                                  onClick={() => handleProcessRefund(ord)}
                                  className="px-2.5 py-1 bg-sky-50 text-sky-700 rounded-lg font-bold cursor-pointer"
                                >
                                  Process Refund
                                </button>
                              )}
                            <button
                              onClick={() => {
                                setSelectedOrderForAssign(ord);
                                setSelectedAgentId(ord.deliveryPerson?._id || ord.deliveryPerson || '');
                                setOrderStatusDraft(ord.deliveryStatus || 'Pending');
                                setPaymentStatusDraft(ord.paymentStatus || 'Pending');
                              }}
                              className="px-2.5 py-1 bg-blue-50 text-blue-700 rounded-lg font-bold cursor-pointer"
                            >
                              Dispatch / Status
                            </button>
                            <button
                              onClick={() => setViewingOrderTracking(ord)}
                              className="px-2.5 py-1 bg-gray-100 dark:bg-gray-800 rounded-lg font-bold cursor-pointer"
                            >
                              Map &amp; Proof
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {orderTotalPages > 1 && (
                  <div className="flex justify-end gap-2 text-xs">
                    <button disabled={orderPage <= 1} onClick={() => setOrderPage((p) => p - 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 cursor-pointer">Prev</button>
                    <span className="py-1 font-bold">Page {orderPage}/{orderTotalPages}</span>
                    <button disabled={orderPage >= orderTotalPages} onClick={() => setOrderPage((p) => p + 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 cursor-pointer">Next</button>
                  </div>
                )}
              </div>
            )}

            {/* REVIEWS */}
            {activeTab === 'reviews' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <h3 className="font-bold text-base text-gray-900 dark:text-white">Ratings &amp; Reviews Moderation ({reviews.length})</h3>
                {reviews.length === 0 ? (
                  <p className="text-xs text-gray-400">No product reviews submitted yet.</p>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-gray-800 text-xs">
                    {reviews.map((r) => (
                      <div key={r._id} className="py-3 flex justify-between items-start gap-4">
                        <div>
                          <div className="font-bold text-gray-900 dark:text-white">
                            {r.productName} <span className="text-amber-500 ml-1">({r.rating}/5 ★)</span>
                          </div>
                          <p className="text-gray-500 mt-0.5">{r.comment}</p>
                          <p className="text-[11px] text-gray-400 mt-0.5">By {r.customer?.name || 'Customer'} · Seller: {r.farmerName}</p>
                        </div>
                        <button onClick={() => handleDeleteReview(r.productId, r._id)} className="text-red-500 hover:bg-red-50 p-1.5 rounded-lg cursor-pointer" title="Remove Review">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SUPPORT TICKETS */}
            {activeTab === 'tickets' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">Complaints &amp; Support Tickets ({filteredTickets.length})</h3>
                  <select
                    value={ticketStatusFilter}
                    onChange={(e) => setTicketStatusFilter(e.target.value)}
                    className="p-2 rounded-xl text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700"
                  >
                    <option value="all">All Statuses</option>
                    {['Open', 'In Progress', 'Resolved', 'Closed'].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                {filteredTickets.length === 0 ? (
                  <p className="text-xs text-gray-400">No support tickets found.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {filteredTickets.map((tk) => (
                      <div key={tk._id} className="p-4 rounded-2xl border border-gray-200 dark:border-gray-800 flex flex-col sm:flex-row justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-gray-900 dark:text-white">{tk.subject}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">{tk.status}</span>
                          </div>
                          <p className="text-gray-600 dark:text-gray-300">{tk.message}</p>
                          <p className="text-gray-400">From: {tk.user?.name || 'User'} ({tk.userRole}) · Category: {tk.category}</p>
                          {tk.adminReply && (
                            <p className="text-emerald-700 dark:text-emerald-400 font-semibold">Reply: {tk.adminReply}</p>
                          )}
                        </div>
                        <button
                          onClick={() => {
                            setReplyModalTicket(tk);
                            setTicketReplyForm({ status: tk.status || 'In Progress', adminReply: tk.adminReply || '' });
                          }}
                          className="self-start px-3.5 py-2 bg-primary text-white rounded-xl font-bold cursor-pointer"
                        >
                          Reply / Resolve
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TRACKING OVERVIEW */}
            {activeTab === 'tracking' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <h3 className="font-bold text-base text-gray-900 dark:text-white">Active In-Transit Orders ({activeDeliveriesList.length})</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {activeDeliveriesList.map((ord) => (
                    <div key={ord._id} className="p-4 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2">
                      <div className="flex justify-between font-bold">
                        <span>Order #{ord._id.slice(-6).toUpperCase()}</span>
                        <span className="text-emerald-600">{ord.deliveryStatus}</span>
                      </div>
                      <p><strong>Driver:</strong> {ord.deliveryPerson?.name || 'Unassigned'}</p>
                      <p><strong>Destination:</strong> {ord.shippingAddress?.city} ({ord.shippingAddress?.recipientName})</p>
                      <button onClick={() => setViewingOrderTracking(ord)} className="text-primary dark:text-emerald-400 font-bold underline cursor-pointer">
                        Open Live Map &amp; Proof
                      </button>
                    </div>
                  ))}
                  {activeDeliveriesList.length === 0 && (
                    <div className="col-span-2 py-8 text-center text-gray-400">No active orders in transit.</div>
                  )}
                </div>
              </div>
            )}

            {/* AUDIT LOGS */}
            {activeTab === 'audit' && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
                <h3 className="font-bold text-base text-gray-900 dark:text-white">Administrative Activity Audit Log</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 dark:bg-gray-800 text-gray-400 font-bold uppercase">
                      <tr>
                        <th className="p-3">Time</th>
                        <th className="p-3">Actor</th>
                        <th className="p-3">Action</th>
                        <th className="p-3">Target</th>
                        <th className="p-3">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {auditLogs.map((log) => (
                        <tr key={log._id}>
                          <td className="p-3 text-gray-400 font-mono">{new Date(log.createdAt).toLocaleString()}</td>
                          <td className="p-3 font-bold">{log.actorName}</td>
                          <td className="p-3 font-bold text-primary dark:text-emerald-400">{log.action}</td>
                          <td className="p-3">{log.targetType}</td>
                          <td className="p-3 font-mono text-[11px] text-gray-500 truncate max-w-xs">{JSON.stringify(log.details || {})}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Add Delivery Partner Modal */}
      {showAddDeliveryModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateDeliveryPartner} className="bg-white dark:bg-gray-900 p-6 rounded-3xl max-w-md w-full space-y-3 shadow-2xl border border-gray-200 dark:border-gray-800 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h4 className="font-bold text-base">Create Delivery Partner</h4>
              <button type="button" onClick={() => setShowAddDeliveryModal(false)}><X size={18} /></button>
            </div>
            <input required placeholder="Full Name" className="input-field" value={deliveryForm.name} onChange={(e) => setDeliveryForm({ ...deliveryForm, name: e.target.value })} />
            <input required type="email" placeholder="Email" className="input-field" value={deliveryForm.email} onChange={(e) => setDeliveryForm({ ...deliveryForm, email: e.target.value })} />
            <input required placeholder="10-Digit Phone" className="input-field" value={deliveryForm.phone} onChange={(e) => setDeliveryForm({ ...deliveryForm, phone: e.target.value })} />
            <input required type="password" placeholder="Temporary Password (min 6 chars)" className="input-field" value={deliveryForm.password} onChange={(e) => setDeliveryForm({ ...deliveryForm, password: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="City / Zone" className="input-field" value={deliveryForm.serviceZone} onChange={(e) => setDeliveryForm({ ...deliveryForm, serviceZone: e.target.value, city: e.target.value })} />
              <input placeholder="Vehicle Number" className="input-field" value={deliveryForm.vehicleNumber} onChange={(e) => setDeliveryForm({ ...deliveryForm, vehicleNumber: e.target.value })} />
            </div>
            <button type="submit" disabled={submittingDelivery} className="btn-primary w-full py-2.5">
              {submittingDelivery ? 'Creating...' : 'Create Account'}
            </button>
          </form>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveUserEdit} className="bg-white dark:bg-gray-900 p-6 rounded-3xl max-w-md w-full space-y-3 shadow-2xl border border-gray-200 dark:border-gray-800 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h4 className="font-bold text-base">Edit User ({editingUser.role})</h4>
              <button type="button" onClick={() => setEditingUser(null)}><X size={18} /></button>
            </div>
            <input required placeholder="Full Name" className="input-field" value={editUserForm.name || ''} onChange={(e) => setEditUserForm({ ...editUserForm, name: e.target.value })} />
            <input placeholder="Phone" className="input-field" value={editUserForm.phone || ''} onChange={(e) => setEditUserForm({ ...editUserForm, phone: e.target.value })} />
            <input placeholder="Address" className="input-field" value={editUserForm.address || ''} onChange={(e) => setEditUserForm({ ...editUserForm, address: e.target.value })} />
            {editingUser.role === 'farmer' && (
              <input placeholder="Farm Name" className="input-field" value={editUserForm.farmName || ''} onChange={(e) => setEditUserForm({ ...editUserForm, farmName: e.target.value })} />
            )}
            {editingUser.role === 'delivery' && (
              <div className="grid grid-cols-3 gap-2">
                <select className="input-field" value={editUserForm.vehicleType || 'Two-Wheeler'} onChange={(e) => setEditUserForm({ ...editUserForm, vehicleType: e.target.value })}>
                  <option value="Two-Wheeler">Two-Wheeler</option>
                  <option value="Three-Wheeler">Three-Wheeler</option>
                  <option value="Mini Truck">Mini Truck</option>
                </select>
                <input placeholder="Vehicle No." className="input-field" value={editUserForm.vehicleNumber || ''} onChange={(e) => setEditUserForm({ ...editUserForm, vehicleNumber: e.target.value })} />
                <input placeholder="Service Zone" className="input-field" value={editUserForm.serviceZone || ''} onChange={(e) => setEditUserForm({ ...editUserForm, serviceZone: e.target.value })} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="District" className="input-field" value={editUserForm.district || ''} onChange={(e) => setEditUserForm({ ...editUserForm, district: e.target.value })} />
              <input placeholder="State" className="input-field" value={editUserForm.state || ''} onChange={(e) => setEditUserForm({ ...editUserForm, state: e.target.value })} />
            </div>
            <select className="input-field" value={editUserForm.accountStatus || 'Active'} onChange={(e) => setEditUserForm({ ...editUserForm, accountStatus: e.target.value })}>
              <option value="Active">Active</option>
              <option value="Suspended">Suspended</option>
            </select>
            <button type="submit" disabled={savingUser} className="btn-primary w-full py-2.5">
              {savingUser ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      )}

      {/* Product Add/Edit Modal */}
      {productModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveProduct} className="bg-white dark:bg-gray-900 p-6 rounded-3xl max-w-md w-full space-y-3 shadow-2xl border border-gray-200 dark:border-gray-800 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h4 className="font-bold text-base">{editingProduct ? 'Edit Product' : 'Add Product'}</h4>
              <button type="button" onClick={() => setProductModalOpen(false)}><X size={18} /></button>
            </div>
            <input required placeholder="Product Name" className="input-field" value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <select className="input-field" value={prodForm.category} onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })}>
                {categories.map((c) => <option key={c._id || c.name} value={c.name}>{c.name}</option>)}
              </select>
              <input placeholder="Unit (kg/pack)" className="input-field" value={prodForm.unit} onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" min="1" placeholder="Price" className="input-field" value={prodForm.price} onChange={(e) => setProdForm({ ...prodForm, price: e.target.value })} />
              <input required type="number" min="0" placeholder="Stock Qty" className="input-field" value={prodForm.quantity} onChange={(e) => setProdForm({ ...prodForm, quantity: e.target.value })} />
            </div>
            <input placeholder="Location" className="input-field" value={prodForm.location} onChange={(e) => setProdForm({ ...prodForm, location: e.target.value })} />
            <input placeholder="Image URL" className="input-field" value={prodForm.image} onChange={(e) => setProdForm({ ...prodForm, image: e.target.value })} />
            <textarea rows={2} placeholder="Description" className="input-field" value={prodForm.description} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} />
            <button type="submit" disabled={savingProd} className="btn-primary w-full py-2.5">
              {savingProd ? 'Saving...' : 'Save Product'}
            </button>
          </form>
        </div>
      )}

      {/* Assign Driver & Update Order Modal */}
      {selectedOrderForAssign && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAssignOrUpdateOrder} className="bg-white dark:bg-gray-900 p-6 rounded-3xl max-w-sm w-full space-y-4 shadow-2xl border border-gray-200 dark:border-gray-800 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h4 className="font-bold text-sm">Manage Order #{selectedOrderForAssign._id.slice(-6).toUpperCase()}</h4>
              <button type="button" onClick={() => setSelectedOrderForAssign(null)}><X size={18} /></button>
            </div>
            <div>
              <label className="block font-bold mb-1">Assign Delivery Partner:</label>
              <select value={selectedAgentId} onChange={(e) => setSelectedAgentId(e.target.value)} className="input-field">
                <option value="">-- Unassigned --</option>
                {deliveryAgents
                  .filter((ag) => (ag.accountStatus || 'Active') === 'Active')
                  .map((ag) => (
                    <option key={ag._id} value={ag._id}>{ag.name} ({ag.phone})</option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">Order Delivery Status:</label>
              <select value={orderStatusDraft} onChange={(e) => setOrderStatusDraft(e.target.value)} className="input-field">
                {['Pending', 'Confirmed', 'Farmer Preparing', 'Processing', 'Packed', 'Pickup Pending', 'Picked Up', 'Out for Delivery', 'Delivered', 'Cancelled', 'Returned'].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">Payment Status ({selectedOrderForAssign.paymentMethod || 'COD'}):</label>
              <select value={paymentStatusDraft} onChange={(e) => setPaymentStatusDraft(e.target.value)} className="input-field">
                {['Pending', 'Completed', 'Failed', 'Refund Pending', 'Refunded'].map((pst) => (
                  <option key={pst} value={pst}>{pst}</option>
                ))}
              </select>
              {selectedOrderForAssign.razorpayPaymentId && (
                <p className="text-[11px] font-mono text-gray-400 mt-1">Razorpay ID: {selectedOrderForAssign.razorpayPaymentId}</p>
              )}
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={assigning} className="btn-primary flex-1 py-2">{assigning ? 'Saving...' : 'Apply Changes'}</button>
              <button type="button" onClick={() => setSelectedOrderForAssign(null)} className="px-3 py-2 border rounded-xl">Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* Order Map & Delivery Proof Modal */}
      {viewingOrderTracking && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-900 rounded-3xl max-w-2xl w-full p-6 border border-gray-200 dark:border-gray-800 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h4 className="font-black text-base">Order #{viewingOrderTracking._id.slice(-8).toUpperCase()} — {viewingOrderTracking.deliveryStatus}</h4>
              <button onClick={() => setViewingOrderTracking(null)}><X size={20} /></button>
            </div>
            <DeliveryMap
              pickupLocation={viewingOrderTracking.pickupLocation}
              deliveryLocation={viewingOrderTracking.shippingAddress?.location}
              deliveryAddress={viewingOrderTracking.shippingAddress}
              liveLocation={viewingOrderTracking.liveLocation}
              deliveryPerson={viewingOrderTracking.deliveryPerson}
              deliveryStatus={viewingOrderTracking.deliveryStatus}
              estimatedArrivalMinutes={viewingOrderTracking.estimatedArrivalMinutes}
            />
            {viewingOrderTracking.deliveryProof?.image && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl text-xs space-y-2">
                <p className="font-bold text-emerald-700 dark:text-emerald-300">Delivery Proof Image:</p>
                <img src={resolveMediaUrl(viewingOrderTracking.deliveryProof.image)} alt="Delivery proof" className="max-h-48 rounded-xl" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Ticket Reply Modal */}
      {replyModalTicket && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleTicketReplySubmit} className="bg-white dark:bg-gray-900 p-6 rounded-3xl max-w-md w-full space-y-4 shadow-2xl border border-gray-200 dark:border-gray-800 text-xs">
            <div className="flex justify-between items-center border-b pb-2">
              <h4 className="font-bold text-sm">Respond to Ticket</h4>
              <button type="button" onClick={() => setReplyModalTicket(null)}><X size={18} /></button>
            </div>
            <p className="font-bold text-gray-900 dark:text-white">{replyModalTicket.subject}</p>
            <p className="text-gray-500">{replyModalTicket.message}</p>
            <div>
              <label className="block font-bold mb-1">Status</label>
              <select value={ticketReplyForm.status} onChange={(e) => setTicketReplyForm({ ...ticketReplyForm, status: e.target.value })} className="input-field">
                {['Open', 'In Progress', 'Resolved', 'Closed'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">Admin Response</label>
              <textarea required rows={3} value={ticketReplyForm.adminReply} onChange={(e) => setTicketReplyForm({ ...ticketReplyForm, adminReply: e.target.value })} className="input-field" />
            </div>
            <button type="submit" disabled={savingTicket} className="btn-primary w-full py-2.5">
              {savingTicket ? 'Sending...' : 'Save Response'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
