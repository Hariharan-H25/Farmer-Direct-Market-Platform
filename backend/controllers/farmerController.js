import User from '../models/User.js';
import { geocodeAddress } from '../utils/geocoder.js';

const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
};

export const getNearbyFarmers = async (req, res) => {
  const { lat, lng, maxDistance } = req.query;

  try {
    const userLat = lat ? parseFloat(lat) : 11.341;
    const userLng = lng ? parseFloat(lng) : 77.7172;
    const maxDist = maxDistance ? parseFloat(maxDistance) : 500;

    const farmers = await User.find({ role: 'farmer', accountStatus: { $ne: 'Suspended' } })
      .select('name farmName phone address location isVerified');

    const nearbyFarmers = (
      await Promise.all(
        farmers.map(async (farmer) => {
          const resolved = await geocodeAddress({
            location: farmer.location?.coordinates,
            district: farmer.location?.district,
            state: farmer.location?.state,
            address: farmer.address
          });

          const distance = calculateDistance(userLat, userLng, resolved.lat, resolved.lng);

          return {
            _id: farmer._id,
            name: farmer.name,
            farmName: farmer.farmName || `${farmer.name}'s Organic Farm`,
            phone: farmer.phone,
            district: farmer.location?.district || 'Erode',
            state: farmer.location?.state || 'Tamil Nadu',
            isVerified: farmer.isVerified,
            coordinates: { lat: resolved.lat, lng: resolved.lng },
            distanceKm: distance
          };
        })
      )
    )
      .filter((f) => f.distanceKm <= maxDist)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    res.status(200).json(nearbyFarmers);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
