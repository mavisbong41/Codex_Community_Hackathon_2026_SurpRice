import Monitoring from './Monitoring';

export default function Dashboard({ mId }) {
  return <Monitoring key={mId} mId={mId} />;
}
