import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { FluidBackdropComponent } from '../../../shared/components/fluid-backdrop/fluid-backdrop.component';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, FluidBackdropComponent],
  template: `
    <div class="auth-page">
      <aside class="auth-story">
        <app-fluid-backdrop />
        <div class="story-content">
          <span class="eyebrow">ACCOUNT RECOVERY</span>
          <h1>Reset your<br><em>access cleanly.</em></h1>
          <p>We will send a secure 30-minute reset link via OCI Email Delivery.</p>
          <div class="story-mark" aria-hidden="true">✳</div>
          <span class="story-caption">DISCOVER. IMAGINE. MAKE IT YOURS.</span>
        </div>
      </aside>
      <section class="auth-form-wrap">
        <div class="auth-card animate-fade-in">
          <a routerLink="/login" class="back-link">← Back to sign in</a>
          <div class="auth-header">
            <span class="eyebrow">PASSWORD RESET</span>
            <h2>Forgot your password?</h2>
            <p>Enter your account email and we will send you a reset link.</p>
          </div>
          <p *ngIf="message" class="info-alert">{{ message }}</p>
          <p *ngIf="error" role="alert" class="form-error">{{ error }}</p>
          <form (ngSubmit)="onSubmit()" #form="ngForm">
            <div class="form-group">
              <label for="forgot-email">Email address</label>
              <input id="forgot-email" type="email" [(ngModel)]="email" name="email" required autocomplete="email" placeholder="you@example.com">
            </div>
            <button type="submit" [disabled]="busy || form.invalid" class="btn btn-secondary btn-full">
              {{ busy ? 'Sending link…' : 'Send reset link' }} <i class="fa-solid fa-paper-plane" aria-hidden="true"></i>
            </button>
          </form>
        </div>
      </section>
    </div>
  `,
  styleUrl: '../auth-panel.scss'
})
export class ForgotPasswordComponent {
  private auth = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);

  email = '';
  busy = false;
  message = '';
  error = '';

  onSubmit() {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.message = '';
    this.auth.forgotPassword(this.email.trim()).subscribe({
      next: res => {
        this.busy = false;
        this.message = res.message || 'If an account exists for that email, a reset link has been sent.';
        this.cdr.markForCheck();
      },
      error: err => {
        this.busy = false;
        this.error = err.error?.message || 'Could not send reset link. Please try again.';
        this.cdr.markForCheck();
      }
    });
  }
}
