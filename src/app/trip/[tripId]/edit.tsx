import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { TripForm } from '../../../components/TripForm';
import { Screen } from '../../../components/ui';
import { useData } from '../../../components/useData';
import { getTrip } from '../../../db/repo';

export default function EditTripScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { data } = useData((db) => getTrip(db, tripId), tripId);
  return <Screen>{data ? <TripForm trip={data} /> : null}</Screen>;
}
