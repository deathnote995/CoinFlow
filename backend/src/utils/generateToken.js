import jwt from 'jsonwebtoken';

const generateToken = (userId, sessionVersion = 0) => {

    return jwt.sign(
        {
            id: userId.toString(),
            sessionVersion
        },
        process.env.JWT_SECRET,
        {
            algorithm: 'HS256',
            expiresIn: process.env.JWT_EXPIRES_IN || '1h'
        }
    );

};

export default generateToken;