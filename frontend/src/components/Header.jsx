import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useState } from 'react';
import AiStatusBanner from './AiStatusBanner.jsx';
export default function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  return <><AiStatusBanner /><header className="site-header"><div className="container">
    <NavLink to="/tutor" className="brand">Momo Talk</NavLink>
    {user && <NavLink to="/tutor" className="nav-pill">Learning corner</NavLink>}
    <div className="nav-user">{user ? <><span>{user.name}</span><button className="btn btn-secondary" onClick={async () => {
      setError(''); try { await logout(); navigate('/login'); } catch (err) { setError(err.message); }
    }}>Log out</button></> : <NavLink to="/tutor/login" className="btn btn-primary">Log in</NavLink>}</div>
  </div></header>{error && <p role="alert" className="form-error">{error}</p>}</>;
}
