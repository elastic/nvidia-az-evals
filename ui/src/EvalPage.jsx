import React, { useEffect, useState } from 'react';
import { EuiCallOut, EuiFlexGroup, EuiFlexItem, EuiLoadingLogo, EuiPageTemplate, EuiSpacer } from '@elastic/eui';
import { Header } from './Header';
import { sitePath } from './site';

export function useSummary() {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch(sitePath('data/summary.json'))
      .then((response) => {
        if (!response.ok) throw new Error(`data/summary.json: HTTP ${response.status}`);
        return response.json();
      })
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { summary, error };
}

export function Loading() {
  return (
    <EuiFlexGroup justifyContent="center">
      <EuiFlexItem grow={false}>
        <EuiSpacer size="xxl" />
        <EuiLoadingLogo logo="logoElastic" size="l" />
      </EuiFlexItem>
    </EuiFlexGroup>
  );
}

export function EvalPage({ colorMode, onToggleColorMode, page, title, description, headerContent, restrictWidth = false, omitHeader = false, hero = null, headerProps = null, children }) {
  useEffect(() => {
    document.title = `${title} - Agentic SOC Eval`;
  }, [title]);

  return (
    <>
      <Header colorMode={colorMode} onToggleColorMode={onToggleColorMode} page={page} {...headerProps} />
      {hero}
      <EuiPageTemplate restrictWidth={restrictWidth} panelled={false} grow={false} offset={hero ? 0 : undefined}>
        {omitHeader ? null : (
          <EuiPageTemplate.Header pageTitle={title} description={description} bottomBorder="extended">
            {headerContent}
          </EuiPageTemplate.Header>
        )}
        <EuiPageTemplate.Section>{children}</EuiPageTemplate.Section>
      </EuiPageTemplate>
    </>
  );
}

export function LoadError({ message }) {
  return (
    <EuiCallOut title="Failed to load site data" color="danger" iconType="error">
      <p>{message}. If you opened this file directly, serve the folder over HTTP instead.</p>
    </EuiCallOut>
  );
}
