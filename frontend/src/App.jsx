import MaintenanceGate from './components/MaintenanceGate';
import AppRoutes from './routes/AppRoutes';

export default function App() {
  return (
    <MaintenanceGate>
      <AppRoutes />
    </MaintenanceGate>
  );
}
