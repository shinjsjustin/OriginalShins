import React from 'react';
import { useNavigate } from 'react-router-dom';
import { clearAllNoteDrafts } from '../../config/noteDrafts';
import '../Styling/Home.css';

const Logout = () => {
    const navigate = useNavigate();

    const handleLogout = () => {
        localStorage.removeItem('token');
        clearAllNoteDrafts();
        navigate('/');
    };

    return (
        <button className="industrial-button" onClick={handleLogout}>
            Logout
        </button>
    );
};

export default Logout;
