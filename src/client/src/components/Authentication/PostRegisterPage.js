import React from 'react';
import { useNavigate } from 'react-router-dom';

// Shown after a successful registration. The account can log in right away.
const PostRegisterPage = () => {
    const navigate = useNavigate();

    return (
        <div style={{ textAlign: 'center', marginTop: '50px' }}>
            <h1>Registration Successful</h1>
            <p>Your account is ready. You can log in now.</p>
            <button
                onClick={() => navigate('/')}
                style={{ marginTop: '20px', padding: '10px 20px', fontSize: '16px', cursor: 'pointer' }}
            >
                Go to Home
            </button>
        </div>
    );
};

export default PostRegisterPage;
