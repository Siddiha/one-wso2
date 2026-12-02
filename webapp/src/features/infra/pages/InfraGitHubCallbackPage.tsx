import { useEffect } from "react";
import { useNavigate } from "react-router";
import { acceptOAuthCallback } from "../github/githubOAuth";
import { consumeGitHubCallbackParams } from "../github/githubCallbackParams";

export default function InfraGitHubCallbackPage() {
  const navigate = useNavigate();

  useEffect(() => {
    // The app entry already took these out of the URL — see githubCallbackParams.
    const { code, state, error } = consumeGitHubCallbackParams();
    const outcome = acceptOAuthCallback(code, state, Date.now(), error);
    navigate(outcome.returnPath, { replace: true });
  }, [navigate]);

  return null;
}