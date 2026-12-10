import { useState, useEffect, useCallback } from 'react';
import {
  User,
  Mail,
  Phone,
  MapPin,
  Camera,
  Save,
  Lock,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Edit3,
  PlusCircle,
  Truck,
  Sprout,
  Upload
} from 'lucide-react';
import {
  fetchProfile,
  updateProfile,
  fetchSavedAddresses,
  addSavedAddress,
  updateSavedAddress,
  deleteSavedAddress,
  resolveMediaUrl
} from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import CameraCapture from '../components/CameraCapture';
import AddressMapPicker from '../components/AddressMapPicker';

const EMPTY_ADDRESS = {
  recipientName: '',
  mobileNumber: '',
  houseFlat: '',
  streetArea: '',
  city: '',
  district: '',
  state: 'Tamil Nadu',
  pincode: '',
  landmark: '',
  deliveryInstructions: '',
  addressType: 'Home',
  isDefault: false,
  location: null
};

const Profile = () => {
  const { updateUser, role } = useAuth();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    farmName: '',
    district: '',
    state: 'Tamil Nadu',
    lat: '',
    lng: '',
    vehicleType: 'Two-Wheeler',
    vehicleNumber: '',
    serviceZone: '',
    isAvailable: true,
    profileImage: ''
  });

  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [savingPassword, setSavingPassword] = useState(false);

  // Saved addresses management
  const [addresses, setAddresses] = useState([]);
  const [editingAddressId, setEditingAddressId] = useState(null);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [addressForm, setAddressForm] = useState(EMPTY_ADDRESS);
  const [savingAddress, setSavingAddress] = useState(false);

  const loadProfileData = useCallback(async () => {
    try {
      setLoading(true);
      const [profRes, addrRes] = await Promise.all([
        fetchProfile(),
        fetchSavedAddresses().catch(() => ({ data: [] }))
      ]);
      const u = profRes.data;
      setForm({
        name: u.name || '',
        email: u.email || '',
        phone: u.phone || '',
        address: u.address || '',
        farmName: u.farmName || '',
        district: u.location?.district || '',
        state: u.location?.state || 'Tamil Nadu',
        lat: u.location?.coordinates?.lat ?? '',
        lng: u.location?.coordinates?.lng ?? '',
        vehicleType: u.deliveryDetails?.vehicleType || 'Two-Wheeler',
        vehicleNumber: u.deliveryDetails?.vehicleNumber || '',
        serviceZone: u.deliveryDetails?.serviceZone || '',
        isAvailable: u.deliveryDetails?.isAvailable ?? true,
        profileImage: u.profileImage || ''
      });
      setAddresses(Array.isArray(addrRes.data) ? addrRes.data : []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(loadProfileData, 0);
    return () => clearTimeout(t);
  }, [loadProfileData]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const fd = new FormData();
      fd.append('name', form.name);
      fd.append('phone', form.phone);
      fd.append('address', form.address);
      if (role === 'farmer') {
        fd.append('farmName', form.farmName);
      }
      fd.append('district', form.district);
      fd.append('state', form.state);
      if (form.lat !== '' && form.lng !== '') {
        fd.append('lat', String(form.lat));
        fd.append('lng', String(form.lng));
      }
      if (role === 'delivery') {
        fd.append('vehicleType', form.vehicleType);
        fd.append('vehicleNumber', form.vehicleNumber);
        fd.append('serviceZone', form.serviceZone);
        fd.append('isAvailable', String(form.isAvailable));
      }
      if (photoFile) {
        fd.append('profileImage', photoFile);
      }

      const { data } = await updateProfile(fd);
      updateUser(data);
      setForm((prev) => ({ ...prev, profileImage: data.profileImage || prev.profileImage }));
      setPhotoFile(null);
      setPhotoPreview('');
      setSuccess('Profile updated successfully!');
      toast?.success('Profile updated');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (passwordForm.newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setSavingPassword(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await updateProfile({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      if (data?.token) {
        updateUser({ token: data.token });
      }
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setSuccess('Password updated securely.');
      toast?.success('Password changed');
    } catch (err) {
      setError(err.response?.data?.message || 'Password update failed.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleOpenAddAddress = () => {
    setEditingAddressId(null);
    setAddressForm({ ...EMPTY_ADDRESS, recipientName: form.name, mobileNumber: form.phone });
    setShowAddressModal(true);
  };

  const handleOpenEditAddress = (addr) => {
    setEditingAddressId(addr._id);
    setAddressForm({
      recipientName: addr.recipientName || '',
      mobileNumber: addr.mobileNumber || '',
      houseFlat: addr.houseFlat || '',
      streetArea: addr.streetArea || '',
      city: addr.city || '',
      district: addr.district || '',
      state: addr.state || 'Tamil Nadu',
      pincode: addr.pincode || '',
      landmark: addr.landmark || '',
      deliveryInstructions: addr.deliveryInstructions || '',
      addressType: addr.addressType || 'Home',
      isDefault: Boolean(addr.isDefault),
      location: addr.location || null
    });
    setShowAddressModal(true);
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    setSavingAddress(true);
    try {
      const { data } = editingAddressId
        ? await updateSavedAddress(editingAddressId, addressForm)
        : await addSavedAddress(addressForm);
      setAddresses(Array.isArray(data) ? data : []);
      setShowAddressModal(false);
      toast?.success(editingAddressId ? 'Address updated' : 'Address saved');
    } catch (err) {
      toast?.error(err.response?.data?.message || 'Failed to save address');
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDeleteAddress = async (addrId) => {
    if (!window.confirm('Delete this saved address?')) return;
    try {
      const { data } = await deleteSavedAddress(addrId);
      setAddresses(Array.isArray(data) ? data : []);
      toast?.success('Address deleted');
    } catch (err) {
      toast?.error(err.response?.data?.message || 'Failed to delete address');
    }
  };

  const displayedPhoto = photoPreview || resolveMediaUrl(form.profileImage);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="animate-spin text-primary" size={36} />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200 dark:border-gray-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center overflow-hidden shrink-0">
            {displayedPhoto ? (
              <img src={displayedPhoto} alt={form.name} className="w-full h-full object-cover" />
            ) : (
              <User size={28} className="text-primary dark:text-emerald-400" />
            )}
          </div>
          <div>
            <h1 className="text-2xl font-black text-gray-900 dark:text-white">{form.name || 'My Profile'}</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">{form.email}</p>
            <span className="inline-block mt-1 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
              {role}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCameraOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-primary hover:bg-[#0c4a29] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Camera size={14} /> Capture Photo
          </button>
          <label className="px-3.5 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer">
            <Upload size={14} /> Upload Photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setPhotoFile(file);
                setPhotoPreview(URL.createObjectURL(file));
              }}
            />
          </label>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 p-3.5 rounded-2xl text-xs flex items-center gap-2">
          <AlertCircle size={16} /> <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 p-3.5 rounded-2xl text-xs flex items-center gap-2">
          <CheckCircle2 size={16} /> <span>{success}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile Details Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200 dark:border-gray-800 space-y-4 shadow-sm"
        >
          <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
            <User size={18} className="text-primary dark:text-emerald-400" /> Personal &amp; Portal Details
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Full Name</label>
              <input
                type="text"
                required
                className="input-field"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div>
              <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Mobile Number</label>
              <div className="relative">
                <Phone size={14} className="absolute left-3 top-3 text-gray-400" />
                <input
                  type="tel"
                  required
                  className="input-field pl-9"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Email (Verified)</label>
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-3 text-gray-400" />
                <input type="email" disabled className="input-field pl-9 opacity-60 cursor-not-allowed" value={form.email} />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Address</label>
              <input
                type="text"
                placeholder="Street, Town/Village"
                className="input-field"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>

            {role === 'farmer' && (
              <div className="sm:col-span-2">
                <label className="block font-bold text-emerald-700 dark:text-emerald-400 mb-1 flex items-center gap-1">
                  <Sprout size={14} /> Farm / Enterprise Name
                </label>
                <input
                  type="text"
                  className="input-field"
                  value={form.farmName}
                  onChange={(e) => setForm({ ...form, farmName: e.target.value })}
                />
              </div>
            )}

            <div>
              <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">District</label>
              <input
                type="text"
                className="input-field"
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
              />
            </div>
            <div>
              <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">State</label>
              <input
                type="text"
                className="input-field"
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
              />
            </div>

            {role === 'delivery' && (
              <>
                <div>
                  <label className="block font-bold text-sky-600 dark:text-sky-400 mb-1 flex items-center gap-1">
                    <Truck size={14} /> Vehicle Type
                  </label>
                  <select
                    className="input-field"
                    value={form.vehicleType}
                    onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
                  >
                    <option value="Two-Wheeler">Two-Wheeler</option>
                    <option value="Three-Wheeler">Three-Wheeler</option>
                    <option value="Mini Truck">Mini Truck</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-sky-600 dark:text-sky-400 mb-1">Vehicle Number</label>
                  <input
                    type="text"
                    placeholder="TN 33 AB 1234"
                    className="input-field"
                    value={form.vehicleNumber}
                    onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-sky-600 dark:text-sky-400 mb-1">Service Zone</label>
                  <input
                    type="text"
                    placeholder="Erode / Coimbatore"
                    className="input-field"
                    value={form.serviceZone}
                    onChange={(e) => setForm({ ...form, serviceZone: e.target.value })}
                  />
                </div>
              </>
            )}
          </div>

          {role === 'farmer' && (
            <div className="pt-2">
              <AddressMapPicker
                title="Pinpoint Farm Pickup Location"
                initialLocation={
                  form.lat && form.lng ? { lat: Number(form.lat), lng: Number(form.lng) } : null
                }
                onLocationConfirmed={(coords, addrData) => {
                  setForm((prev) => ({
                    ...prev,
                    lat: coords.lat,
                    lng: coords.lng,
                    district: addrData?.district || prev.district,
                    state: addrData?.state || prev.state
                  }));
                }}
              />
            </div>
          )}

          <button type="submit" disabled={saving} className="btn-primary w-full py-3 text-sm">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{saving ? 'Saving Changes...' : 'Save Profile Changes'}</span>
          </button>
        </form>

        {/* Right Column: Password Change & Saved Addresses */}
        <div className="lg:col-span-5 space-y-6">
          <form
            onSubmit={handlePasswordChange}
            className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200 dark:border-gray-800 space-y-4 shadow-sm"
          >
            <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
              <Lock size={18} className="text-amber-500" /> Change Password
            </h2>

            <div className="space-y-3 text-xs">
              <input
                type="password"
                required
                placeholder="Current Password"
                className="input-field"
                value={passwordForm.currentPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="New Password (min 6 characters)"
                className="input-field"
                value={passwordForm.newPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Confirm New Password"
                className="input-field"
                value={passwordForm.confirmPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
              />
            </div>

            <button
              type="submit"
              disabled={savingPassword}
              className="w-full py-2.5 rounded-xl bg-gray-900 dark:bg-emerald-700 hover:bg-gray-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {savingPassword ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
              Update Password
            </button>
          </form>

          {/* Saved Delivery Addresses */}
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200 dark:border-gray-800 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                <MapPin size={18} className="text-primary dark:text-emerald-400" /> Saved Addresses ({addresses.length})
              </h2>
              <button
                type="button"
                onClick={handleOpenAddAddress}
                className="text-xs font-bold text-primary dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <PlusCircle size={14} /> Add New
              </button>
            </div>

            <div className="space-y-3">
              {addresses.map((addr) => (
                <div
                  key={addr._id}
                  className="p-3.5 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-gray-900 dark:text-white">
                      {addr.recipientName} ({addr.addressType})
                      {addr.isDefault && (
                        <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                          Default
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditAddress(addr)}
                        className="text-blue-600 hover:text-blue-700 p-1 cursor-pointer"
                        title="Edit Address"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAddress(addr._id)}
                        className="text-red-500 hover:text-red-600 p-1 cursor-pointer"
                        title="Delete Address"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <p className="text-gray-500 dark:text-gray-400">
                    {[
                      addr.houseFlat,
                      addr.streetArea,
                      addr.city,
                      addr.district && addr.district.trim().toLowerCase() !== (addr.city || '').trim().toLowerCase()
                        ? addr.district
                        : null,
                      addr.state
                    ]
                      .filter(Boolean)
                      .join(', ')}{' '}
                    - {addr.pincode}
                  </p>
                  <p className="text-[11px] text-gray-400">Phone: {addr.mobileNumber}</p>
                </div>
              ))}
              {addresses.length === 0 && (
                <p className="text-xs text-gray-400 text-center py-4">No saved delivery addresses yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit Saved Address Modal */}
      {showAddressModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-900 rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-800 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
              <h3 className="font-black text-base text-gray-900 dark:text-white">
                {editingAddressId ? 'Edit Saved Address' : 'Add New Delivery Address'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddressModal(false)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <AddressMapPicker
              key={editingAddressId || 'new-profile-address'}
              initialLocation={addressForm.location}
              onLocationConfirmed={(coords, parsed) => {
                setAddressForm((prev) => ({
                  ...prev,
                  location: coords,
                  streetArea: parsed?.streetArea || prev.streetArea,
                  city: parsed?.city || prev.city,
                  district: parsed?.district || prev.district,
                  state: parsed?.state || prev.state,
                  pincode: parsed?.pincode || prev.pincode
                }));
              }}
            />

            <form onSubmit={handleSaveAddress} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input
                type="text"
                required
                placeholder="Recipient Name *"
                className="input-field"
                value={addressForm.recipientName}
                onChange={(e) => setAddressForm({ ...addressForm, recipientName: e.target.value })}
              />
              <input
                type="tel"
                required
                maxLength={10}
                placeholder="10-Digit Mobile *"
                className="input-field"
                value={addressForm.mobileNumber}
                onChange={(e) => setAddressForm({ ...addressForm, mobileNumber: e.target.value.replace(/\D/g, '') })}
              />
              <input
                type="text"
                required
                placeholder="House / Flat No. *"
                className="input-field"
                value={addressForm.houseFlat}
                onChange={(e) => setAddressForm({ ...addressForm, houseFlat: e.target.value })}
              />
              <input
                type="text"
                required
                placeholder="Street / Area *"
                className="input-field"
                value={addressForm.streetArea}
                onChange={(e) => setAddressForm({ ...addressForm, streetArea: e.target.value })}
              />
              <input
                type="text"
                required
                placeholder="City *"
                className="input-field"
                value={addressForm.city}
                onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })}
              />
              <input
                type="text"
                required
                placeholder="District *"
                className="input-field"
                value={addressForm.district}
                onChange={(e) => setAddressForm({ ...addressForm, district: e.target.value })}
              />
              <input
                type="text"
                required
                placeholder="State *"
                className="input-field"
                value={addressForm.state}
                onChange={(e) => setAddressForm({ ...addressForm, state: e.target.value })}
              />
              <input
                type="text"
                required
                maxLength={6}
                placeholder="6-Digit PIN Code *"
                className="input-field"
                value={addressForm.pincode}
                onChange={(e) => setAddressForm({ ...addressForm, pincode: e.target.value.replace(/\D/g, '') })}
              />
              <select
                className="input-field"
                value={addressForm.addressType}
                onChange={(e) => setAddressForm({ ...addressForm, addressType: e.target.value })}
              >
                <option value="Home">Home</option>
                <option value="Work">Work</option>
                <option value="Other">Other</option>
              </select>
              <label className="flex items-center gap-2 text-gray-600 dark:text-gray-300 font-bold">
                <input
                  type="checkbox"
                  checked={addressForm.isDefault}
                  onChange={(e) => setAddressForm({ ...addressForm, isDefault: e.target.checked })}
                />
                Set as Default Address
              </label>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddressModal(false)}
                  className="btn-secondary py-2 px-4 text-xs"
                >
                  Cancel
                </button>
                <button type="submit" disabled={savingAddress} className="btn-primary py-2 px-5 text-xs">
                  {savingAddress ? 'Saving...' : 'Save Address'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CameraCapture
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        defaultFacingMode="user"
        title="Capture Profile Photo"
        subtitle="Take a profile picture using your camera or upload an image file."
        onCapture={(file, url) => {
          setPhotoFile(file);
          setPhotoPreview(url);
        }}
      />
    </div>
  );
};

export default Profile;
