
import User from "../models/User.model.js";
import logger from "../utils/logger.js";

// Common profile response structure
const formatUserProfile = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    isEmailVerified: user.isEmailVerified,
    balanceAlertThreshold: user.balanceAlertThreshold ?? 500,
    themePreference: user.themePreference,
    createdAt: user.createdAt
});


// 1. Get authenticated user profile

export const getUserProfile = async (req, res) => {

    return res.status(200).json({
        success: true,
        data: formatUserProfile(req.user)
    });

};


// 2. Update authenticated user profile

export const updateUserProfile = async (req, res) => {

    try {

        const userId = req.user._id;

        const {
            name,
            phone,
            balanceAlertThreshold,
            themePreference
        } = req.body || {};

        const updateData = {};


        // Validate name

        if (name !== undefined) {

            if (
                typeof name !== 'string' ||
                !name.trim() ||
                name.trim().length > 100
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please enter a valid name.'
                });
            }

            updateData.name = name.trim();
        }


        // Validate optional phone number

        if (phone !== undefined) {

            if (
                typeof phone !== 'string' ||
                (
                    phone.trim() !== '' &&
                    !/^[6-9]\d{9}$/.test(phone.trim())
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please enter a valid 10-digit mobile number.'
                });
            }

            updateData.phone = phone.trim();
        }


        // Validate balance alert threshold

        if (balanceAlertThreshold !== undefined) {

            if (
                typeof balanceAlertThreshold !== 'number' ||
                !Number.isFinite(balanceAlertThreshold) ||
                balanceAlertThreshold < 0 ||
                balanceAlertThreshold > 1000000000
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please enter a valid balance alert threshold.'
                });
            }

            updateData.balanceAlertThreshold =
                balanceAlertThreshold;
        }


        // Retain theme update compatibility

        if (themePreference !== undefined) {

            if (!['light', 'dark'].includes(themePreference)) {

                return res.status(400).json({
                    success: false,
                    message: 'Invalid theme preference.'
                });

            }

            updateData.themePreference = themePreference;
        }


        // Reject empty update requests

        if (Object.keys(updateData).length === 0) {

            return res.status(400).json({
                success: false,
                message: 'No profile changes provided.'
            });

        }


        // Update only the authenticated user's profile

        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { $set: updateData },
            {
                new: true,
                runValidators: true
            }
        );


        if (!updatedUser) {

            return res.status(404).json({
                success: false,
                message: 'User not found.'
            });

        }


        logger.info(`User profile updated: ${userId}`);

        return res.status(200).json({
            success: true,
            message: 'Profile updated successfully.',
            data: formatUserProfile(updatedUser)
        });


    } catch (error) {

        logger.error(`Profile update error: ${error.name}`);

        return res.status(500).json({
            success: false,
            message: 'Unable to update profile.'
        });

    }

};


// 3. Standalone theme update

export const userThemeUpdate = async (req, res) => {

    try {

        const userId = req.user._id;

        const { themePreference } = req.body || {};

        if (!['light', 'dark'].includes(themePreference)) {

            return res.status(400).json({
                success: false,
                message: 'Invalid theme preference.'
            });

        }


        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { $set: { themePreference } },
            {
                new: true,
                runValidators: true
            }
        ).select('themePreference');


        if (!updatedUser) {

            return res.status(404).json({
                success: false,
                message: 'User not found.'
            });

        }


        return res.status(200).json({
            success: true,
            message: 'Theme updated successfully.',
            data: {
                themePreference: updatedUser.themePreference
            }
        });


    } catch (error) {

        logger.error(`Theme update error: ${error.name}`);

        return res.status(500).json({
            success: false,
            message: 'Unable to update theme.'
        });

    }

};
